from __future__ import annotations

import threading

from lock_agent.agent_service import LockShiftAgent
from web_runtime.base_service import BaseAgentService


class LockShiftWebService(BaseAgentService):
    agent_id = "agent"
    display_name = "agent"
    subtitle = "人工智能代理（测试）"
    description = "聊天式智能锁班，可实时查看思考过程与执行状态。"
    default_placeholder = "直接输入锁班需求"
    busy_placeholder = "当前有任务正在处理，请稍等"
    waiting_placeholder = "agent 正在等你补充信息，直接继续回复就行"

    def __init__(self, base_dir):
        self.agent = LockShiftAgent(base_dir=base_dir)
        self._waiting_event: threading.Event | None = None
        self._waiting_reply = ""
        self._waiting_context: dict = {}
        self._reasoning_message_id = ""
        super().__init__(base_dir=base_dir)

    def _init_welcome_messages(self) -> None:
        self.add_message(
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
        self.set_service_state(
            mode="idle",
            busy=False,
            waiting=False,
            owner_client_id="",
            title="空闲",
            detail="当前没有任务，你可以直接发消息开始智能锁班。",
        )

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
                self.add_message(role="user", kind="chat", text=message_text)
                self._waiting_reply = message_text
                waiting_event = self._waiting_event
                self._waiting_event = None
                self._waiting_context = {}
                self.set_service_state(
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

            precheck_error = self.agent.get_precheck_error()
            if precheck_error:
                self.add_message(role="user", kind="chat", text=message_text)
                self.add_message(role="assistant", kind="chat", text=precheck_error)
                return {"accepted": True}

            self._active_client_id = client_id
            self._reasoning_message_id = ""
            self.add_message(role="user", kind="chat", text=message_text)
            self.set_service_state(
                mode="running",
                busy=True,
                waiting=False,
                owner_client_id=client_id,
                title="处理中",
                detail="agent 已接收任务，正在解析并准备执行。",
            )
            self._worker_thread = threading.Thread(
                target=self._run_task,
                args=(message_text,),
                daemon=True,
            )
            self._worker_thread.start()
            return {"accepted": True}

    def _run_task(self, raw_text: str) -> None:
        try:
            self.agent.run_task(
                raw_text=raw_text,
                preview_only=False,
                event_handler=self._handle_agent_event,
                input_provider=self._wait_for_user_reply,
            )
        except Exception as error:
            self._close_reasoning_message()
            self.add_message(
                role="assistant",
                kind="error",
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
            self.set_service_state(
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
            self.add_message(role="assistant", kind="status", text=text, meta={"stage": event.get("stage", "")})
            return

        if event_type in {"text", "preview_text", "execution_summary_text"}:
            self.add_message(role="assistant", kind="chat", text=event.get("text", ""))

    def _append_reasoning(self, text: str) -> None:
        if not text:
            return
        with self._lock:
            if not self._reasoning_message_id:
                self._reasoning_message_id = self.add_message(
                    role="assistant",
                    kind="reasoning",
                    text="",
                )
            message_id = self._reasoning_message_id

        self.append_message(message_id, text)

    def _close_reasoning_message(self) -> None:
        with self._lock:
            self._reasoning_message_id = ""

    def _wait_for_user_reply(self, prompt: str, context: dict | None = None) -> str:
        wait_context = context or {}
        event = threading.Event()

        self._close_reasoning_message()
        self.add_message(role="assistant", kind="chat", text=prompt, meta=wait_context)

        with self._lock:
            owner_id = self._active_client_id
            self._waiting_event = event
            self._waiting_reply = ""
            self._waiting_context = dict(wait_context)

        self.set_service_state(
            mode="waiting_user_reply",
            busy=True,
            waiting=True,
            owner_client_id=owner_id,
            title="等待你的回复",
            detail=self._build_wait_detail(prompt=prompt, wait_context=wait_context),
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

    def handle_download(self, client_id: str):
        return {"error": "not_supported"}, 404, None, "", "application/octet-stream"
