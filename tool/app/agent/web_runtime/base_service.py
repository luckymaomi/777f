from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from pathlib import Path

from web_runtime.event_hub import EventHub


class BaseAgentService(ABC):
    agent_id = ""
    display_name = ""
    subtitle = ""
    description = ""
    default_placeholder = "直接输入你的消息"
    busy_placeholder = "当前有任务正在处理，请稍等"
    waiting_placeholder = "agent 正在等你继续回复"

    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.project_root = base_dir.parent
        self.hub = EventHub()
        self._lock = threading.RLock()
        self._active_client_id = ""
        self._worker_thread: threading.Thread | None = None
        self._init_welcome_messages()

    def get_descriptor(self) -> dict:
        return {
            "agent_id": self.agent_id,
            "display_name": self.display_name,
            "subtitle": self.subtitle,
            "description": self.description,
        }

    def subscribe(self):
        return self.hub.subscribe()

    def unsubscribe(self, subscriber) -> None:
        self.hub.unsubscribe(subscriber)

    def get_state_for_client(self, client_id: str) -> dict:
        snapshot = self.hub.get_snapshot()
        service = snapshot["service"]
        is_owner = bool(client_id) and client_id == service.get("owner_client_id", "")
        can_send = (not service["busy"]) or (is_owner and service["waiting"])

        if not service["busy"]:
            placeholder = self.default_placeholder
        elif is_owner and service["waiting"]:
            placeholder = self.waiting_placeholder
        else:
            placeholder = self.busy_placeholder

        snapshot["service"] = {
            **service,
            "is_owner": is_owner,
            "can_send": can_send,
            "placeholder": placeholder,
        }
        extra_state = self.build_extra_state(client_id)
        if extra_state:
            snapshot.update(extra_state)
        return snapshot

    def build_extra_state(self, client_id: str) -> dict:
        return {}

    def emit_workflow_state(self, payload: dict) -> None:
        self.hub.publish({"type": "workflow_state", "workflow": payload})

    def add_message(self, role: str, text: str, kind: str = "chat", meta: dict | None = None) -> str:
        return self.hub.add_message(role=role, text=text, kind=kind, meta=meta)

    def append_message(self, message_id: str, text: str) -> None:
        self.hub.append_message(message_id, text)

    def set_service_state(
        self,
        mode: str,
        busy: bool,
        waiting: bool,
        owner_client_id: str = "",
        title: str = "",
        detail: str = "",
    ) -> None:
        self.hub.set_service_state(
            mode=mode,
            busy=busy,
            waiting=waiting,
            owner_client_id=owner_client_id,
            title=title,
            detail=detail,
        )

    def reject_if_busy(self, client_id: str) -> str | None:
        snapshot = self.hub.get_snapshot()
        service = snapshot["service"]
        owner_id = service.get("owner_client_id", "")
        if service["busy"] and client_id != owner_id:
            return "当前有任务正在处理，请稍等。"
        return None

    @abstractmethod
    def _init_welcome_messages(self) -> None:
        raise NotImplementedError

    def handle_chat(self, client_id: str, text: str) -> dict:
        return {"accepted": False, "reply": "当前 Agent 不支持纯文本消息。"}

    def handle_action(
        self,
        action: str,
        client_id: str,
        fields: dict[str, object] | None = None,
        files: dict[str, dict] | None = None,
    ) -> tuple[dict, int]:
        return {"error": "action_not_found"}, 404

    def handle_download(self, client_id: str):
        return {"error": "download_not_found"}, 404, None, "", "application/octet-stream"
