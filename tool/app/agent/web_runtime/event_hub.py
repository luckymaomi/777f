from __future__ import annotations

import queue
import threading
from datetime import datetime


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
            "detail": "",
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
