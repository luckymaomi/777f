from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path

from lock_agent.config_loader import load_leave_types, load_settings, load_skill_text
from lock_agent.crew_directory import CrewDirectorySkill
from lock_agent.deepseek_client import DeepSeekClient
from lock_agent.models import ExecutionReport, ParsedRequest
from lock_agent.parser import LockShiftParser
from lock_agent.reporter import ReportWriter


class LockShiftAgent:
    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.project_root = base_dir.parent
        self.settings = load_settings(base_dir)
        self.leave_types = load_leave_types(base_dir)
        self.skill_text = load_skill_text(base_dir)
        self.client = DeepSeekClient(self.settings["llm"])
        self.parser = LockShiftParser(
            client=self.client,
            skill_text=self.skill_text,
            leave_types=self.leave_types,
        )
        self.crew_directory_skill = CrewDirectorySkill(
            project_root=self.project_root,
            skill_settings=(self.settings.get("skills", {}) or {}).get("crew_lookup", {}),
        )
        self.executor = None
        report_dir = self.base_dir / self.settings["agent"].get("report_dir", "runs")
        self.report_writer = ReportWriter(report_dir=report_dir)

    def get_precheck_error(self) -> str | None:
        return self.client.get_configuration_error()

    def run_cli(self) -> None:
        parser = argparse.ArgumentParser(description="最小锁班 Agent")
        parser.add_argument("--text", help="直接传入一段锁班需求")
        parser.add_argument("--input-file", help="从文件读取锁班需求")
        parser.add_argument("--preview", action="store_true", help="只解析和补全，不执行锁班")
        args = parser.parse_args()

        if args.text or args.input_file:
            raw_text = self._read_request_from_args(args.text, args.input_file)
            self._run_single_task(raw_text, preview_only=args.preview)
            return

        self._run_interactive()

    def _run_interactive(self) -> None:
        print("锁班 Agent 已启动。")
        print("请直接输入你的锁班需求。")
        print("输入完成后，单独输入 END。")
        print("想退出就输入 QUIT。")

        while True:
            raw_text = self._read_multiline_input()
            if not raw_text:
                continue
            if raw_text.strip().upper() == "QUIT":
                print("已退出。")
                return

            self._run_single_task(raw_text, preview_only=False)

    def _run_single_task(self, raw_text: str, preview_only: bool) -> None:
        self.run_task(raw_text=raw_text, preview_only=preview_only)

    def run_task(
        self,
        raw_text: str,
        preview_only: bool = False,
        event_handler=None,
        input_provider=None,
    ) -> tuple[ExecutionReport, Path]:
        precheck_error = self.get_precheck_error()
        if precheck_error:
            parsed = ParsedRequest(
                summary="未配置 DeepSeek API",
                can_execute=False,
                missing_information=[precheck_error],
                raw_text=raw_text,
                parser_mode="llm_required",
            )
            self._emit_preview(parsed, event_handler=event_handler)

            report = ExecutionReport(
                started_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                finished_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                summary=parsed.summary,
                parser_mode=parsed.parser_mode,
                raw_text=raw_text,
                parsed_request=parsed.to_dict(),
                notes=["DeepSeek API Key 未配置，本次没有执行。"],
            )
            run_dir = self.report_writer.write(report)
            self._emit_text("本次没有执行。", event_handler=event_handler)
            return report, run_dir

        parse_guidance = self.crew_directory_skill.build_parse_guidance(raw_text)
        self._emit_phase("lock_shift skill", "正在解析意图", event_handler=event_handler)
        parsed = self.parser.parse(
            raw_text,
            extra_guidance=parse_guidance,
            stream_listener=self._build_stream_listener(event_handler),
        )
        self._emit_phase("lock_shift skill", "解析完成", event_handler=event_handler)

        parsed = self._apply_skills(parsed, event_handler=event_handler)
        parsed = self._retry_multi_person_parse_if_needed(
            raw_text,
            parsed,
            event_handler=event_handler,
        )
        parsed = self._maybe_collect_missing_information(
            parsed,
            event_handler=event_handler,
            input_provider=input_provider,
        )
        self._emit_preview(parsed, event_handler=event_handler)

        report = ExecutionReport(
            started_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            summary=parsed.summary,
            parser_mode=parsed.parser_mode,
            raw_text=raw_text,
            parsed_request=parsed.to_dict(),
            notes=list(parsed.notes),
        )

        if not parsed.can_execute:
            report.finished_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            report.notes.append("信息不完整，本次只做了解析预览，没有执行。")
            run_dir = self.report_writer.write(report)
            self._emit_text("本次没有执行。", event_handler=event_handler)
            return report, run_dir

        should_execute = not preview_only and self._ask_should_execute(input_provider=input_provider)
        if not should_execute:
            report.finished_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            report.notes.append("用户选择暂不执行。")
            run_dir = self.report_writer.write(report)
            self._emit_text("已取消执行。", event_handler=event_handler)
            return report, run_dir

        self._emit_phase(
            "lock_shift tool",
            f"开始执行，共 {len(parsed.records)} 条",
            event_handler=event_handler,
        )
        executor = self._ensure_executor()
        report.items = executor.execute(
            parsed.records,
            event_handler=event_handler,
            input_provider=input_provider,
        )
        report.finished_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        run_dir = self.report_writer.write(report)
        self._emit_execution_summary(report, event_handler=event_handler)
        return report, run_dir

    def _maybe_collect_missing_information(
        self,
        parsed: ParsedRequest,
        event_handler=None,
        input_provider=None,
    ) -> ParsedRequest:
        max_rounds = 2
        current = parsed
        rounds = 0

        while current.missing_information and rounds < max_rounds:
            self._emit_phase("lock_shift skill", "还缺少一些信息", event_handler=event_handler)
            for item in current.missing_information:
                self._emit_text(f"- {item}", event_handler=event_handler)

            extra = self._read_user_input(
                prompt="如果你愿意补充，请直接输入一段补充说明；直接回车表示不补充： ",
                input_provider=input_provider,
                context={
                    "wait_type": "missing_information",
                    "missing_information": list(current.missing_information),
                    "raw_text": current.raw_text,
                },
            )
            if not extra:
                return current

            merged_text = f"{current.raw_text}\n补充信息：{extra}"
            self._emit_phase("lock_shift skill", "正在结合补充信息重新解析", event_handler=event_handler)
            current = self.parser.parse(
                merged_text,
                extra_guidance=self.crew_directory_skill.build_parse_guidance(merged_text),
                stream_listener=self._build_stream_listener(event_handler),
            )
            current = self._apply_skills(current, event_handler=event_handler)
            current = self._retry_multi_person_parse_if_needed(
                merged_text,
                current,
                event_handler=event_handler,
            )
            rounds += 1

        return current

    def _emit_preview(self, parsed: ParsedRequest, event_handler=None) -> None:
        lines = [
            f"lock_shift skill：{parsed.summary}",
            f"执行判断：{'可以直接执行' if parsed.can_execute else '还不能执行'}",
        ]

        if parsed.records:
            lines.append(f"待处理记录：{len(parsed.records)} 条")
            for index, record in enumerate(parsed.records, start=1):
                lines.append(f"{index}. {record.display_text()} | 类型代码: {record.leave_type_code}")

        if parsed.missing_information:
            lines.append("缺少信息：")
            for item in parsed.missing_information:
                lines.append(f"- {item}")

        if parsed.notes:
            lines.append("过程说明：")
            for note in parsed.notes:
                lines.append(f"- {note}")

        text = "\n".join(lines)
        if event_handler:
            event_handler({"type": "preview_text", "text": text, "parsed": parsed.to_dict()})
            return

        print(text)
        print("")

    def _ask_should_execute(self, input_provider=None) -> bool:
        if not self.settings["agent"].get("ask_before_execute", True):
            return True

        while True:
            choice = self._read_user_input(
                prompt="是否现在开始执行锁班？(y/n): ",
                input_provider=input_provider,
                context={"wait_type": "execute_confirm"},
            ).strip().lower()
            if not choice:
                return False
            if choice == "y":
                return True
            if choice == "n":
                return False
            self._emit_text("请输入 y 或 n。")

    @staticmethod
    def _read_request_from_args(text: str | None, input_file: str | None) -> str:
        if text:
            return text.strip()
        if input_file:
            return Path(input_file).read_text(encoding="utf-8").strip()
        return ""

    @staticmethod
    def _read_multiline_input() -> str:
        lines: list[str] = []
        while True:
            line = input()
            if line.strip().upper() == "END":
                break
            if line.strip().upper() == "QUIT" and not lines:
                return "QUIT"
            lines.append(line)
        return "\n".join(lines).strip()

    def _ensure_executor(self):
        if self.executor is not None:
            return self.executor

        from lock_agent.legacy_adapter import LegacyLockExecutor

        self.executor = LegacyLockExecutor(
            project_root=self.project_root,
            browser_settings=self.settings["browser"],
            stop_on_conflict=bool(self.settings["agent"].get("stop_on_conflict", True)),
        )
        return self.executor

    def _apply_skills(self, parsed: ParsedRequest, event_handler=None) -> ParsedRequest:
        if self._needs_crew_lookup(parsed):
            self._emit_phase("crew_lookup skill", "正在匹配姓名和员工号", event_handler=event_handler)
            enriched = self.crew_directory_skill.enrich(parsed)
            self._emit_phase("crew_lookup skill", "匹配完成", event_handler=event_handler)
            return enriched
        return parsed

    def _retry_multi_person_parse_if_needed(
        self,
        raw_text: str,
        parsed: ParsedRequest,
        event_handler=None,
    ) -> ParsedRequest:
        detected_names = self.crew_directory_skill.detect_name_mentions(raw_text)
        if len(detected_names) <= 1:
            return parsed
        if len(parsed.records) >= len(detected_names):
            return parsed

        self._emit_phase("lock_shift skill", "检测到多人输入，正在重新拆分记录", event_handler=event_handler)
        retry_guidance = self.crew_directory_skill.build_parse_guidance(raw_text, strong_mode=True)
        retried = self.parser.parse(
            raw_text,
            extra_guidance=retry_guidance,
            stream_listener=self._build_stream_listener(event_handler),
        )
        retried = self._apply_skills(retried, event_handler=event_handler)

        if len(retried.records) >= len(parsed.records):
            return retried
        return parsed

    @staticmethod
    def _emit_phase(stage: str, message: str, event_handler=None) -> None:
        if event_handler:
            event_handler({"type": "phase", "stage": stage, "message": message})
            return
        print(f"{stage}：{message}")

    @staticmethod
    def _needs_crew_lookup(parsed: ParsedRequest) -> bool:
        for record in parsed.records:
            if not record.employee_id:
                return True
        for item in parsed.missing_information:
            if "employee_id" in item or "员工号" in item:
                return True
        return False

    def _emit_execution_summary(self, report: ExecutionReport, event_handler=None) -> None:
        lines = [
            (
                f"执行完成：成功 {report.success_count()} 条，"
                f"失败 {report.failed_count()} 条，"
                f"跳过 {report.skipped_count()} 条"
            )
        ]
        if report.items:
            lines.append("本次结果：")
            for index, item in enumerate(report.items, start=1):
                status_label = {
                    "success": "成功",
                    "failed": "失败",
                    "skipped": "跳过",
                }.get(item.status, item.status)
                lines.append(f"{index}. {status_label} | {item.record.display_text()} | {item.message}")

        text = "\n".join(lines)
        if event_handler:
            event_handler({"type": "execution_summary_text", "text": text, "report": report.to_dict()})
            return
        print(text)

    @staticmethod
    def _emit_text(text: str, event_handler=None) -> None:
        if event_handler:
            event_handler({"type": "text", "text": text})
            return
        print(text)

    @staticmethod
    def _build_stream_listener(event_handler=None):
        if not event_handler:
            return None

        def _listener(kind: str, text: str) -> None:
            if kind == "reasoning":
                event_handler({"type": "reasoning_chunk", "text": text})
            elif kind == "answer":
                event_handler({"type": "answer_chunk", "text": text})

        return _listener

    @staticmethod
    def _read_user_input(prompt: str, input_provider=None, context: dict | None = None) -> str:
        if input_provider:
            return (input_provider(prompt, context or {}) or "").strip()

        try:
            return input(prompt).strip()
        except EOFError:
            return ""
