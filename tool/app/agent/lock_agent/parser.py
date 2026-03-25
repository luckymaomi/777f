from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from lock_agent.deepseek_client import DeepSeekAuthenticationError, DeepSeekClient, DeepSeekConfigurationError
from lock_agent.models import LockRecord, ParsedRequest


class LockShiftParser:
    def __init__(
        self,
        client: DeepSeekClient,
        skill_text: str,
        leave_types: dict[str, str],
    ):
        self.client = client
        self.skill_text = skill_text
        self.leave_types = leave_types

    def parse(self, raw_text: str, extra_guidance: str = "", stream_listener=None) -> ParsedRequest:
        raw_text = raw_text.strip()
        if not raw_text:
            return ParsedRequest(
                summary="没有收到有效输入",
                can_execute=False,
                missing_information=["请输入锁班需求。"],
                raw_text=raw_text,
                parser_mode="empty",
            )

        if not self.client.available():
            return ParsedRequest(
                summary="未配置 DeepSeek API",
                can_execute=False,
                missing_information=["请先在 config/settings.json 里填写 DeepSeek API Key。"],
                raw_text=raw_text,
                parser_mode="llm_required",
            )

        try:
            return self._parse_with_llm(
                raw_text,
                extra_guidance=extra_guidance,
                stream_listener=stream_listener,
            )
        except DeepSeekConfigurationError as error:
            return ParsedRequest(
                summary="未配置 DeepSeek API",
                can_execute=False,
                missing_information=[str(error)],
                raw_text=raw_text,
                parser_mode="llm_required",
            )
        except DeepSeekAuthenticationError as error:
            return ParsedRequest(
                summary="DeepSeek API Key 无效",
                can_execute=False,
                missing_information=[str(error)],
                raw_text=raw_text,
                parser_mode="llm_auth_error",
            )
        except Exception as error:
            return ParsedRequest(
                summary="DeepSeek 解析失败",
                can_execute=False,
                missing_information=["本次没有拿到可执行的结构化结果，请修改表达后重试。"],
                notes=[f"DeepSeek 请求或解析失败：{error}"],
                raw_text=raw_text,
                parser_mode="llm_error",
            )

    def _parse_with_llm(self, raw_text: str, extra_guidance: str = "", stream_listener=None) -> ParsedRequest:
        leave_type_text = "\n".join(f"- {code}: {label}" for code, label in self.leave_types.items())
        system_prompt = (
            "你是一个中文业务 Agent，专门把‘锁班’指令整理成结构化 JSON。\n"
            "你必须严格按技能说明做，不得编造字段。\n\n"
            f"{self.skill_text}"
        )
        user_prompt = (
            "请把下面用户原话整理成 JSON。\n"
            f"今天日期参考为：{datetime.now().strftime('%Y-%m-%d')}。\n"
            "支持把‘今天/明天/后天’换算成绝对日期。\n"
            "用户输入可能包含多个人、多行、多句，必须把每个人拆成一条独立记录。\n"
            "如果一段输入里有 3 个人，就返回 3 条 records。\n"
            "如果用户还说了备注、理由、原因或说明，也要提取到对应记录的 reason 字段；没有就留空字符串。\n"
            "可用锁班类型如下：\n"
            f"{leave_type_text}\n\n"
            f"{extra_guidance}\n"
            "只返回 JSON 对象。\n"
            "用户原话如下：\n"
            f"{raw_text}"
        )

        data = self.client.chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            stream_listener=stream_listener,
        )
        return self._normalize_result(data, raw_text=raw_text)

    def _normalize_result(self, data: dict[str, Any], raw_text: str) -> ParsedRequest:
        records: list[LockRecord] = []
        for item in data.get("records", []):
            records.append(
                LockRecord(
                    employee_id=str(item.get("employee_id", "")).strip(),
                    employee_name=str(item.get("employee_name", "")).strip(),
                    leave_type_code=str(item.get("leave_type_code", "")).strip(),
                    leave_type_label=str(item.get("leave_type_label", "")).strip(),
                    start_date=str(item.get("start_date", "")).strip(),
                    end_date=str(item.get("end_date", "")).strip(),
                    reason=str(item.get("reason", "")).strip(),
                    source_text=str(item.get("source_text", "")).strip(),
                )
            )

        result = ParsedRequest(
            summary=str(data.get("summary", "")).strip() or "锁班需求解析结果",
            can_execute=bool(data.get("can_execute", False)),
            missing_information=[str(item).strip() for item in data.get("missing_information", []) if str(item).strip()],
            records=records,
            notes=[str(item).strip() for item in data.get("notes", []) if str(item).strip()],
            raw_text=raw_text,
            parser_mode="llm",
        )
        return self._finalize_result(result)

    def _finalize_result(self, result: ParsedRequest) -> ParsedRequest:
        normalized_records: list[LockRecord] = []
        missing = list(result.missing_information)

        for index, record in enumerate(result.records, start=1):
            record.employee_id = re.sub(r"\D", "", record.employee_id)[:6]
            record.start_date = self._normalize_date(record.start_date)
            record.end_date = self._normalize_date(record.end_date)

            if record.start_date and not record.end_date:
                record.end_date = record.start_date

            if not record.leave_type_code and record.leave_type_label:
                resolved_code, resolved_label = self._resolve_leave_type(record.leave_type_label)
                record.leave_type_code = resolved_code
                if resolved_label:
                    record.leave_type_label = resolved_label

            if record.leave_type_code and not record.leave_type_label:
                record.leave_type_label = self.leave_types.get(record.leave_type_code, "")

            if not self._record_has_any_value(record):
                continue

            if not re.fullmatch(r"\d{6}", record.employee_id or "") and not record.employee_name:
                missing.append(f"第 {index} 条缺少有效员工号，且没有可用于匹配的姓名。")
            if not record.leave_type_code:
                missing.append(f"第 {index} 条缺少有效锁班类型。")
            if not record.start_date:
                missing.append(f"第 {index} 条缺少开始日期。")
            if not record.end_date:
                missing.append(f"第 {index} 条缺少结束日期。")

            normalized_records.append(record)

        result.records = normalized_records
        result.missing_information = self._dedupe(missing)
        result.can_execute = bool(result.records) and not result.missing_information

        if not result.summary:
            if result.records:
                result.summary = f"共识别到 {len(result.records)} 条锁班记录"
            else:
                result.summary = "没有识别出可执行的锁班记录"

        return result

    def _resolve_leave_type(self, text: str) -> tuple[str, str]:
        source = text.strip()
        if not source:
            return "", ""

        source_tokens = re.findall(r"[A-Z_/]+|[\u4e00-\u9fa5]{2,}", source)
        for code, label in self.leave_types.items():
            if source == code or source == label:
                return code, label
            if code in source or label in source:
                return code, label
            label_tokens = re.findall(r"[A-Z_/]+|[\u4e00-\u9fa5]{2,}", label)
            for label_token in label_tokens:
                compact_label_token = re.sub(r"[（）()_\-]", "", label_token)
                if not compact_label_token:
                    continue
                if compact_label_token in source:
                    return code, label
                for token in source_tokens:
                    compact_token = re.sub(r"[（）()_\-]", "", token)
                    if len(compact_token) >= 2 and compact_label_token in compact_token:
                        return code, label
        return "", ""

    @staticmethod
    def _normalize_date(date_text: str) -> str:
        date_text = (date_text or "").strip()
        if not date_text:
            return ""

        date_text = date_text.replace(".", "-").replace("/", "-")
        try:
            parsed = datetime.strptime(date_text, "%Y-%m-%d")
            return parsed.strftime("%Y-%m-%d")
        except ValueError:
            return ""

    @staticmethod
    def _record_has_any_value(record: LockRecord) -> bool:
        return any(
            [
                record.employee_id,
                record.employee_name,
                record.leave_type_code,
                record.start_date,
                record.end_date,
            ]
        )

    @staticmethod
    def _dedupe(items: list[str]) -> list[str]:
        seen: set[str] = set()
        result: list[str] = []
        for item in items:
            if item not in seen:
                seen.add(item)
                result.append(item)
        return result
