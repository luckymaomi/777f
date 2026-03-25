from __future__ import annotations

import re
from pathlib import Path

from openpyxl import load_workbook

from lock_agent.models import LockRecord, ParsedRequest


class CrewDirectorySkill:
    def __init__(self, project_root: Path, skill_settings: dict | None = None):
        settings = skill_settings or {}
        self.project_root = project_root
        self.enabled = bool(settings.get("enabled", True))
        self.configured_path = str(settings.get("excel_path", "template/机组花名册.xlsx")).strip()
        self.excel_path = self._resolve_excel_path()
        self.load_error = ""
        self.rows: list[dict[str, str]] = []
        self.index_by_name: dict[str, list[dict[str, str]]] = {}

        if self.enabled:
            self._load_rows()

    def enrich(self, parsed: ParsedRequest) -> ParsedRequest:
        if not self.enabled:
            return parsed

        notes = list(parsed.notes)
        missing = [item for item in parsed.missing_information if item.strip()]

        if self.load_error:
            missing.append(f"花名册技能不可用：{self.load_error}")
            parsed.notes = self._dedupe(notes)
            parsed.missing_information = self._dedupe(missing)
            parsed.can_execute = False
            return parsed

        for index, record in enumerate(parsed.records, start=1):
            if self._is_valid_employee_id(record.employee_id):
                continue

            name = (record.employee_name or "").strip()
            if not name:
                inferred_name = self._infer_name_from_text(record, parsed)
                if inferred_name:
                    record.employee_name = inferred_name
                    name = inferred_name
                    notes.append(f"第 {index} 条已从原始文本识别姓名：{name}")

            if not name:
                missing.append(f"第 {index} 条没有员工号，且没有姓名，无法通过花名册匹配。")
                continue

            match = self._lookup_by_name(name)
            if match["status"] == "matched":
                record.employee_id = match["employee_id"]
                record.employee_name = match["employee_name"]
                notes.append(
                    f"第 {index} 条已通过花名册补全员工号：{record.employee_name} -> {record.employee_id}"
                )
                continue

            if match["status"] == "ambiguous":
                missing.append(
                    f"第 {index} 条姓名“{name}”匹配到多个员工号：{match['display']}，请你明确指定。"
                )
                continue

            missing.append(f"第 {index} 条姓名“{name}”未在花名册中找到，请确认姓名。")

        parsed.notes = self._dedupe(notes)
        parsed.missing_information = self._remove_stale_missing_messages(
            parsed.records,
            self._dedupe(missing),
        )
        parsed.can_execute = bool(parsed.records) and not parsed.missing_information and all(
            self._is_valid_employee_id(record.employee_id) for record in parsed.records
        )
        return parsed

    def detect_name_mentions(self, text: str) -> list[str]:
        if not self.enabled or not self.rows:
            return []

        normalized_text = self._normalize_name(text)
        if not normalized_text:
            return []

        matches: list[tuple[int, int, str]] = []
        for row in self.rows:
            candidate_name = row["employee_name"]
            normalized_name = self._normalize_name(candidate_name)
            position = normalized_text.find(normalized_name)
            if position >= 0:
                matches.append((position, -len(normalized_name), candidate_name))

        matches.sort()
        result: list[str] = []
        seen: set[str] = set()
        for _position, _neg_len, name in matches:
            if name not in seen:
                seen.add(name)
                result.append(name)
        return result

    def build_parse_guidance(self, text: str, strong_mode: bool = False) -> str:
        names = self.detect_name_mentions(text)
        if not names:
            return ""

        fragments = self._extract_name_fragments(text, names)
        lines = [
            "来自 crew_lookup skill 的预检测信息：",
            f"- 可能涉及的姓名：{'、'.join(names)}",
            f"- 预检测到的独立姓名数量：{len(names)}",
        ]
        if fragments:
            lines.append("- 原文片段参考：")
            for index, fragment in enumerate(fragments, start=1):
                lines.append(f"  {index}. {fragment}")
        if strong_mode and len(names) > 1:
            lines.append(
                f"- 这是多人输入。除非明确判断某个姓名不是锁班对象，否则 records 应覆盖这 {len(names)} 个姓名。"
            )
        else:
            lines.append("- 如果这些姓名都在表达锁班请求，请把他们分别拆成独立 records。")
        return "\n".join(lines) + "\n"

    def _resolve_excel_path(self) -> Path:
        configured_path = Path(self.configured_path)
        if configured_path.is_absolute():
            if configured_path.exists():
                return configured_path
        else:
            candidate = self.project_root / configured_path
            if candidate.exists():
                return candidate

        template_dir = self.project_root / "template"
        roster_files = [path for path in template_dir.glob("*.xlsx") if "花名册" in path.name]
        primary_files = [path for path in roster_files if "样例" not in path.name]
        if primary_files:
            return sorted(primary_files)[0]
        if roster_files:
            return sorted(roster_files)[0]

        return self.project_root / configured_path

    def _load_rows(self) -> None:
        if not self.excel_path.exists():
            self.load_error = f"找不到花名册文件：{self.excel_path}"
            return

        try:
            workbook = load_workbook(self.excel_path, read_only=True, data_only=True)
            worksheet = workbook[workbook.sheetnames[0]]

            for row in worksheet.iter_rows(min_row=2, values_only=True):
                if not row or len(row) < 2:
                    continue

                employee_id = self._normalize_employee_id(row[0])
                employee_name = self._normalize_name(row[1])
                if not employee_id or not employee_name:
                    continue

                item = {
                    "employee_id": employee_id,
                    "employee_name": employee_name,
                }
                self.rows.append(item)
                normalized_name = self._normalize_name(employee_name)
                self.index_by_name.setdefault(normalized_name, []).append(item)
        except Exception as error:
            self.load_error = f"读取花名册失败：{error}"

    def _lookup_by_name(self, name: str) -> dict[str, str]:
        normalized_name = self._normalize_name(name)
        if not normalized_name:
            return {"status": "not_found"}

        exact_matches = self.index_by_name.get(normalized_name, [])
        if len(exact_matches) == 1:
            return {"status": "matched", **exact_matches[0]}
        if len(exact_matches) > 1:
            return {
                "status": "ambiguous",
                "display": self._format_candidates(exact_matches),
            }

        fuzzy_matches = []
        for row in self.rows:
            candidate_name = self._normalize_name(row["employee_name"])
            if normalized_name in candidate_name or candidate_name in normalized_name:
                fuzzy_matches.append(row)

        deduped = self._dedupe_candidates(fuzzy_matches)
        if len(deduped) == 1:
            return {"status": "matched", **deduped[0]}
        if len(deduped) > 1:
            return {
                "status": "ambiguous",
                "display": self._format_candidates(deduped),
            }
        return {"status": "not_found"}

    def _infer_name_from_text(self, record: LockRecord, parsed: ParsedRequest) -> str:
        candidate_texts = [record.source_text or "", parsed.raw_text or ""]
        matches: list[dict[str, str]] = []

        for text in candidate_texts:
            normalized_text = self._normalize_name(text)
            if not normalized_text:
                continue
            for row in self.rows:
                candidate_name = row["employee_name"]
                normalized_name = self._normalize_name(candidate_name)
                if normalized_name and normalized_name in normalized_text:
                    matches.append(row)

        deduped = self._dedupe_candidates(matches)
        if len(deduped) == 1:
            return deduped[0]["employee_name"]
        return ""

    def _extract_name_fragments(self, text: str, names: list[str]) -> list[str]:
        raw_lines = [line.strip() for line in re.split(r"[\r\n]+", text) if line.strip()]
        if not raw_lines:
            raw_lines = [part.strip() for part in re.split(r"[；;。]", text) if part.strip()]

        fragments: list[str] = []
        for line in raw_lines:
            line_names = self.detect_name_mentions(line)
            if line_names:
                fragments.append(line)

        if fragments:
            return fragments[:8]

        if names:
            return [text.strip()]
        return []

    @staticmethod
    def _normalize_employee_id(value) -> str:
        if value is None:
            return ""
        digits = re.sub(r"\D", "", str(value))
        if len(digits) >= 6:
            return digits[:6]
        return ""

    @staticmethod
    def _normalize_name(value) -> str:
        if value is None:
            return ""
        return re.sub(r"\s+", "", str(value)).strip()

    @staticmethod
    def _is_valid_employee_id(employee_id: str) -> bool:
        return bool(re.fullmatch(r"\d{6}", (employee_id or "").strip()))

    @staticmethod
    def _dedupe(items: list[str]) -> list[str]:
        seen: set[str] = set()
        result: list[str] = []
        for item in items:
            if item not in seen:
                seen.add(item)
                result.append(item)
        return result

    @staticmethod
    def _dedupe_candidates(rows: list[dict[str, str]]) -> list[dict[str, str]]:
        seen: set[tuple[str, str]] = set()
        result: list[dict[str, str]] = []
        for row in rows:
            key = (row["employee_id"], row["employee_name"])
            if key not in seen:
                seen.add(key)
                result.append(row)
        return result

    @staticmethod
    def _format_candidates(rows: list[dict[str, str]]) -> str:
        preview = [f"{row['employee_id']} {row['employee_name']}" for row in rows[:5]]
        if len(rows) > 5:
            preview.append(f"...共 {len(rows)} 个候选")
        return "、".join(preview)

    def _remove_stale_missing_messages(self, records: list[LockRecord], missing: list[str]) -> list[str]:
        has_unresolved_employee_id = any(not self._is_valid_employee_id(record.employee_id) for record in records)
        has_unresolved_name = any(not (record.employee_name or "").strip() for record in records)

        filtered: list[str] = []
        for item in missing:
            normalized_item = item.strip().lower()
            if not has_unresolved_employee_id and (
                "employee_id" in normalized_item
                or "employee id" in normalized_item
                or "员工号" in item
                or "工号" in item
                or "缺少有效员工号" in item
                or "没有员工号" in item
                or "补全" in item and ("employee_id" in normalized_item or "员工号" in item or "工号" in item)
            ):
                continue
            if not has_unresolved_name and "没有姓名" in item:
                continue
            filtered.append(item)

        return self._dedupe(filtered)
