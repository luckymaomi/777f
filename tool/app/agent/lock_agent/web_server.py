from __future__ import annotations

import json
import queue
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from lock_agent.agent_service import LockShiftAgent


class EventHub:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._history: list[dict] = []
        self._subscribers: list[queue.Queue] = []
        self._next_message_id = 1
        self._service_state = {
            "mode": "idle",
            "busy": False,
            "waiting": False,
            "owner_client_id": "",
            "title": "空闲",
            "detail": "当前没有任务，你可以直接发消息开始智能锁班。",
        }

    def add_message(self, role: str, text: str, kind: str = "chat", meta: dict | None = None) -> str:
        with self._lock:
            message_id = f"m{self._next_message_id}"
            self._next_message_id += 1
            message = {
                "id": message_id,
                "role": role,
                "kind": kind,
                "text": text,
                "meta": meta or {},
                "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }
            self._history.append(message)

        self.publish({"type": "message", "message": message})
        return message_id

    def append_message(self, message_id: str, text: str) -> None:
        with self._lock:
            for item in self._history:
                if item["id"] == message_id:
                    item["text"] += text
                    break
            else:
                return

        self.publish({"type": "patch", "message_id": message_id, "text": text})

    def set_service_state(
        self,
        mode: str,
        busy: bool,
        waiting: bool,
        owner_client_id: str = "",
        title: str = "",
        detail: str = "",
    ) -> None:
        with self._lock:
            self._service_state = {
                "mode": mode,
                "busy": busy,
                "waiting": waiting,
                "owner_client_id": owner_client_id,
                "title": title,
                "detail": detail,
            }

        self.publish({"type": "service_state", "service": dict(self._service_state)})

    def get_snapshot(self) -> dict:
        with self._lock:
            return {
                "history": [dict(item) for item in self._history],
                "service": dict(self._service_state),
            }

    def subscribe(self) -> queue.Queue:
        subscriber: queue.Queue = queue.Queue()
        with self._lock:
            self._subscribers.append(subscriber)
        return subscriber

    def unsubscribe(self, subscriber: queue.Queue) -> None:
        with self._lock:
            if subscriber in self._subscribers:
                self._subscribers.remove(subscriber)

    def publish(self, event: dict) -> None:
        with self._lock:
            subscribers = list(self._subscribers)
        for subscriber in subscribers:
            subscriber.put(event)


class AgentWebService:
    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.agent = LockShiftAgent(base_dir=base_dir)
        self.hub = EventHub()
        self._lock = threading.RLock()
        self._active_client_id = ""
        self._worker_thread: threading.Thread | None = None
        self._waiting_event: threading.Event | None = None
        self._waiting_reply = ""
        self._waiting_context: dict = {}
        self._reasoning_message_id = ""
        self._init_welcome_messages()

    def _init_welcome_messages(self) -> None:
        self.hub.add_message(
            role="assistant",
            kind="chat",
            text=(
                "你好，我是 agent。\n"
                "当前能力：人工智能代理（测试）—— 主要负责智能锁班。\n"
                "你可以直接告诉我谁需要锁班、锁什么类型、哪天开始到哪天结束。\n"
                "如果有理由，也可以直接告诉我理由；如果没有，不说也可以。\n"
                "如果信息不够，我会继续问你的。"
            ),
        )
        self.hub.set_service_state(
            mode="idle",
            busy=False,
            waiting=False,
            owner_client_id="",
            title="空闲",
            detail="当前没有任务，你可以直接发消息开始智能锁班。",
        )

    def get_state_for_client(self, client_id: str) -> dict:
        snapshot = self.hub.get_snapshot()
        service = snapshot["service"]
        is_owner = bool(client_id) and client_id == service.get("owner_client_id", "")
        can_send = (not service["busy"]) or (is_owner and service["waiting"])

        if not service["busy"]:
            placeholder = "直接输入锁班需求"
        elif is_owner and service["waiting"]:
            placeholder = "agent 正在等你补充信息，直接继续回复就行"
        else:
            placeholder = "当前有任务正在处理，请稍等"

        snapshot["service"] = {
            **service,
            "is_owner": is_owner,
            "can_send": can_send,
            "placeholder": placeholder,
        }
        return snapshot

    def subscribe(self) -> queue.Queue:
        return self.hub.subscribe()

    def unsubscribe(self, subscriber: queue.Queue) -> None:
        self.hub.unsubscribe(subscriber)

    def handle_chat(self, client_id: str, text: str) -> dict:
        message_text = (text or "").strip()
        client_id = (client_id or "").strip()

        if not client_id:
            return {"accepted": False, "reply": "客户端标识缺失，请刷新页面后重试。"}
        if not message_text:
            return {"accepted": False, "reply": "请输入内容后再发送。"}

        with self._lock:
            waiting = self._waiting_event is not None
            owner_id = self._active_client_id
            worker_alive = self._worker_thread is not None and self._worker_thread.is_alive()

            if waiting and client_id == owner_id:
                self.hub.add_message(role="user", kind="chat", text=message_text)
                self._waiting_reply = message_text
                waiting_event = self._waiting_event
                self._waiting_event = None
                self._waiting_context = {}
                self._set_service_state(
                    mode="running",
                    busy=True,
                    waiting=False,
                    owner_client_id=owner_id,
                    title="处理中",
                    detail="已收到你的补充信息，正在继续执行。",
                )
                if waiting_event is not None:
                    waiting_event.set()
                return {"accepted": True}

            if worker_alive or waiting:
                return {"accepted": False, "reply": "当前有任务正在处理，请稍等。"}

            self._active_client_id = client_id
            self._reasoning_message_id = ""
            self.hub.add_message(role="user", kind="chat", text=message_text)
            self._set_service_state(
                mode="running",
                busy=True,
                waiting=False,
                owner_client_id=client_id,
                title="处理中",
                detail="agent 已接收任务，正在解析并准备执行。",
            )
            self._worker_thread = threading.Thread(
                target=self._run_task,
                args=(message_text, client_id),
                daemon=True,
            )
            self._worker_thread.start()
            return {"accepted": True}

    def _run_task(self, raw_text: str, client_id: str) -> None:
        try:
            self.agent.run_task(
                raw_text=raw_text,
                preview_only=False,
                event_handler=self._handle_agent_event,
                input_provider=self._wait_for_user_reply,
            )
        except Exception as error:
            self._close_reasoning_message()
            self.hub.add_message(
                role="assistant",
                kind="chat",
                text=f"任务执行失败：{error}",
            )
        finally:
            with self._lock:
                self._active_client_id = ""
                self._worker_thread = None
                self._waiting_event = None
                self._waiting_reply = ""
                self._waiting_context = {}
                self._reasoning_message_id = ""
            self._set_service_state(
                mode="idle",
                busy=False,
                waiting=False,
                owner_client_id="",
                title="空闲",
                detail="当前没有任务，你可以继续发送新的锁班需求。",
            )

    def _handle_agent_event(self, event: dict) -> None:
        event_type = event.get("type", "")

        if event_type == "reasoning_chunk":
            self._append_reasoning(event.get("text", ""))
            return

        self._close_reasoning_message()

        if event_type == "phase":
            text = f"{event.get('stage', '')}：{event.get('message', '')}".strip("：")
            self.hub.add_message(role="assistant", kind="status", text=text, meta={"stage": event.get("stage", "")})
            return

        if event_type in {"text", "preview_text", "execution_summary_text"}:
            self.hub.add_message(role="assistant", kind="chat", text=event.get("text", ""))

    def _append_reasoning(self, text: str) -> None:
        if not text:
            return
        with self._lock:
            if not self._reasoning_message_id:
                self._reasoning_message_id = self.hub.add_message(
                    role="assistant",
                    kind="reasoning",
                    text="",
                )
            message_id = self._reasoning_message_id

        self.hub.append_message(message_id, text)

    def _close_reasoning_message(self) -> None:
        with self._lock:
            self._reasoning_message_id = ""

    def _wait_for_user_reply(self, prompt: str, context: dict | None = None) -> str:
        wait_context = context or {}
        event = threading.Event()

        self._close_reasoning_message()
        self.hub.add_message(role="assistant", kind="chat", text=prompt, meta=wait_context)

        with self._lock:
            owner_id = self._active_client_id
            self._waiting_event = event
            self._waiting_reply = ""
            self._waiting_context = dict(wait_context)

        detail = self._build_wait_detail(prompt=prompt, wait_context=wait_context)
        self._set_service_state(
            mode="waiting_user_reply",
            busy=True,
            waiting=True,
            owner_client_id=owner_id,
            title="等待你的回复",
            detail=detail,
        )

        event.wait()

        with self._lock:
            reply = self._waiting_reply

        return reply

    @staticmethod
    def _build_wait_detail(prompt: str, wait_context: dict) -> str:
        wait_type = wait_context.get("wait_type", "")
        if wait_type == "manual_login":
            return "正在等待你在本机浏览器完成登录。完成后，回到聊天窗口回复一句话即可继续。"
        if wait_type == "manual_navigation":
            return "正在等待你在本机浏览器进入“非生产任务录入”页面。进入后，回到聊天窗口回复一句话即可继续。"
        if wait_type == "missing_information":
            return "信息还不完整，请直接用聊天形式补充说明。"
        return prompt

    def _set_service_state(
        self,
        mode: str,
        busy: bool,
        waiting: bool,
        owner_client_id: str,
        title: str,
        detail: str,
    ) -> None:
        self.hub.set_service_state(
            mode=mode,
            busy=busy,
            waiting=waiting,
            owner_client_id=owner_client_id,
            title=title,
            detail=detail,
        )


def run_agent_server(base_dir: Path, host: str = "", port: int = 8765) -> None:
    service = AgentWebService(base_dir=base_dir)

    class AgentRequestHandler(BaseHTTPRequestHandler):
        server_version = "AgentHTTP/1.0"

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/health":
                self._send_json({"ok": True, "service": "agent"})
                return

            if path == "/api/state":
                params = parse_qs(parsed.query)
                client_id = (params.get("client_id") or [""])[0]
                self._send_json(service.get_state_for_client(client_id))
                return

            if path == "/api/stream":
                self._stream_events()
                return

            self._send_json({"error": "not_found"}, status=404)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)

            if parsed.path != "/api/chat":
                self._send_json({"error": "not_found"}, status=404)
                return

            payload = self._read_json_body()
            result = service.handle_chat(
                client_id=str(payload.get("client_id", "")).strip(),
                text=str(payload.get("text", "")).strip(),
            )
            self._send_json(result)

        def log_message(self, format: str, *args) -> None:
            return

        def _read_json_body(self) -> dict:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            raw_body = self.rfile.read(length)
            if not raw_body:
                return {}
            return json.loads(raw_body.decode("utf-8"))

        def _send_json(self, payload: dict, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _stream_events(self) -> None:
            subscriber = service.subscribe()
            try:
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Connection", "keep-alive")
                self.end_headers()

                while True:
                    try:
                        event = subscriber.get(timeout=15)
                        chunk = f"data: {json.dumps(event, ensure_ascii=False)}\n\n".encode("utf-8")
                        self.wfile.write(chunk)
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": ping\n\n")
                        self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                return
            finally:
                service.unsubscribe(subscriber)

        def _send_cors_headers(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

    resolved_host = host or "0.0.0.0"
    server = ThreadingHTTPServer((resolved_host, port), AgentRequestHandler)
    print(f"agent 后台已启动：http://{resolved_host}:{port}")
    print("现在可以打开 tool/app/agent 页面进行聊天测试。")
    server.serve_forever()
