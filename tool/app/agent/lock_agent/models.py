from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class LockRecord:
    employee_id: str = ""
    employee_name: str = ""
    leave_type_code: str = ""
    leave_type_label: str = ""
    start_date: str = ""
    end_date: str = ""
    reason: str = ""
    source_text: str = ""

    def display_text(self) -> str:
        name = self.employee_name or "未知姓名"
        leave_text = self.leave_type_label or self.leave_type_code or "未知类型"
        base = f"{self.employee_id or '??????'} {name} {leave_text} {self.start_date or '?'} ~ {self.end_date or '?'}"
        if self.reason:
            return f"{base} | 备注: {self.reason}"
        return base

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ParsedRequest:
    summary: str = ""
    can_execute: bool = False
    missing_information: list[str] = field(default_factory=list)
    records: list[LockRecord] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    raw_text: str = ""
    parser_mode: str = "llm"

    def to_dict(self) -> dict[str, Any]:
        return {
            "summary": self.summary,
            "can_execute": self.can_execute,
            "missing_information": self.missing_information,
            "records": [record.to_dict() for record in self.records],
            "notes": self.notes,
            "raw_text": self.raw_text,
            "parser_mode": self.parser_mode,
        }


@dataclass
class ExecutionItem:
    record: LockRecord
    status: str
    message: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "record": self.record.to_dict(),
            "status": self.status,
            "message": self.message,
        }


@dataclass
class ExecutionReport:
    started_at: str
    finished_at: str = ""
    summary: str = ""
    parser_mode: str = ""
    raw_text: str = ""
    parsed_request: dict[str, Any] = field(default_factory=dict)
    items: list[ExecutionItem] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def success_count(self) -> int:
        return sum(1 for item in self.items if item.status == "success")

    def failed_count(self) -> int:
        return sum(1 for item in self.items if item.status == "failed")

    def skipped_count(self) -> int:
        return sum(1 for item in self.items if item.status == "skipped")

    def to_dict(self) -> dict[str, Any]:
        return {
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "summary": self.summary,
            "parser_mode": self.parser_mode,
            "raw_text": self.raw_text,
            "parsed_request": self.parsed_request,
            "notes": self.notes,
            "items": [item.to_dict() for item in self.items],
            "stats": {
                "success": self.success_count(),
                "failed": self.failed_count(),
                "skipped": self.skipped_count(),
            },
        }
