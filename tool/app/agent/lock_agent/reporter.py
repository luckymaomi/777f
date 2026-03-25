from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from lock_agent.models import ExecutionReport


class ReportWriter:
    def __init__(self, report_dir: Path):
        self.report_dir = report_dir
        self.report_dir.mkdir(parents=True, exist_ok=True)

    def write(self, report: ExecutionReport) -> Path:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        run_dir = self.report_dir / timestamp
        run_dir.mkdir(parents=True, exist_ok=True)

        json_path = run_dir / "report.json"
        text_path = run_dir / "report.txt"

        with json_path.open("w", encoding="utf-8") as file:
            json.dump(report.to_dict(), file, ensure_ascii=False, indent=2)

        with text_path.open("w", encoding="utf-8") as file:
            file.write(self._to_text(report))

        return run_dir

    @staticmethod
    def _to_text(report: ExecutionReport) -> str:
        lines = [
            "锁班 Agent 运行报告",
            "=" * 40,
            f"开始时间: {report.started_at}",
            f"结束时间: {report.finished_at}",
            f"任务摘要: {report.summary}",
            f"解析模式: {report.parser_mode}",
            "",
            "原始输入:",
            report.raw_text,
            "",
            "执行结果:",
        ]

        if not report.items:
            lines.append("- 本次没有执行任何记录。")
        else:
            for item in report.items:
                lines.append(f"- [{item.status}] {item.record.display_text()} | {item.message}")

        if report.notes:
            lines.extend(["", "备注:"])
            for note in report.notes:
                lines.append(f"- {note}")

        return "\n".join(lines)
