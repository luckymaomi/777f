from __future__ import annotations

import cgi
import json
import queue
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from web_services.lock_shift_service import LockShiftWebService


def run_platform_server(base_dir: Path, host: str = "", port: int = 8765) -> None:
    services = {
        "agent": LockShiftWebService(base_dir=base_dir),
    }

    class PlatformRequestHandler(BaseHTTPRequestHandler):
        server_version = "AgentPlatformHTTP/1.0"

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/")
            parts = [part for part in path.split("/") if part]

            if path == "/api/health":
                self._send_json({"ok": True, "service": "agent-platform"})
                return

            if path == "/api/agents":
                self._send_json({"agents": [service.get_descriptor() for service in services.values()]})
                return

            if len(parts) >= 4 and parts[:2] == ["api", "agents"]:
                agent_id = parts[2]
                service = services.get(agent_id)
                if service is None:
                    self._send_json({"error": "agent_not_found"}, status=404)
                    return

                if parts[3] == "state":
                    client_id = (parse_qs(parsed.query).get("client_id") or [""])[0]
                    self._send_json(service.get_state_for_client(client_id))
                    return

                if parts[3] == "stream":
                    self._stream_events(service)
                    return

                if parts[3] == "download":
                    client_id = (parse_qs(parsed.query).get("client_id") or [""])[0]
                    payload, status, file_bytes, filename, content_type = service.handle_download(client_id)
                    if file_bytes is not None:
                        self._send_file(file_bytes, filename, content_type)
                        return
                    self._send_json(payload, status=status)
                    return

            self._send_json({"error": "not_found"}, status=404)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/")
            parts = [part for part in path.split("/") if part]

            if len(parts) < 4 or parts[:2] != ["api", "agents"]:
                self._send_json({"error": "not_found"}, status=404)
                return

            agent_id = parts[2]
            service = services.get(agent_id)
            if service is None:
                self._send_json({"error": "agent_not_found"}, status=404)
                return

            if parts[3] == "chat":
                payload = self._read_json_body()
                result = service.handle_chat(
                    client_id=str(payload.get("client_id", "")).strip(),
                    text=str(payload.get("text", "")).strip(),
                )
                self._send_json(result)
                return

            if parts[3] == "actions" and len(parts) >= 5:
                action = parts[4]
                content_type = self.headers.get("Content-Type", "")
                if content_type.startswith("multipart/form-data"):
                    fields, files = self._read_multipart_body()
                else:
                    payload = self._read_json_body()
                    fields = dict(payload)
                    files = {}

                client_id = str(fields.get("client_id", "")).strip()
                payload, status = service.handle_action(
                    action=action,
                    client_id=client_id,
                    fields=fields,
                    files=files,
                )
                self._send_json(payload, status=status)
                return

            self._send_json({"error": "not_found"}, status=404)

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

        def _read_multipart_body(self) -> tuple[dict[str, str], dict[str, dict]]:
            environ = {
                "REQUEST_METHOD": "POST",
                "CONTENT_TYPE": self.headers.get("Content-Type", ""),
            }
            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ=environ,
                keep_blank_values=True,
            )

            fields: dict[str, str] = {}
            files: dict[str, dict] = {}

            for key in form.keys():
                item = form[key]
                if isinstance(item, list):
                    item = item[0]
                if item.filename:
                    files[key] = {
                        "filename": item.filename,
                        "content_type": item.type or "application/octet-stream",
                        "data": item.file.read(),
                    }
                else:
                    fields[key] = item.value

            return fields, files

        def _send_json(self, payload: dict, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_file(self, file_bytes: bytes, filename: str, content_type: str) -> None:
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(file_bytes)))
            self.end_headers()
            self.wfile.write(file_bytes)

        def _stream_events(self, service) -> None:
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
    server = ThreadingHTTPServer((resolved_host, port), PlatformRequestHandler)
    print(f"agent 后台已启动：http://{resolved_host}:{port}")
    print("现在可以打开 tool/app/agent 页面进行测试。")
    server.serve_forever()
