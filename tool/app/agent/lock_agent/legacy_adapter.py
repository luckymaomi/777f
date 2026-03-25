from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, BrowserContext, Page, Playwright, sync_playwright

from lock_agent.models import ExecutionItem, LockRecord


class LegacyLockExecutor:
    def __init__(self, project_root: Path, browser_settings: dict, stop_on_conflict: bool = True):
        self.project_root = project_root
        self.browser_settings = browser_settings
        self.stop_on_conflict = stop_on_conflict
        self.action_timeout_ms = int(browser_settings.get("action_timeout_ms", 120000))
        self.legacy = self._load_legacy_module()
        self.playwright: Playwright | None = None
        self.browser: Browser | None = None
        self.context: BrowserContext | None = None
        self.page: Page | None = None

    def _load_legacy_module(self) -> Any:
        module_path = self.project_root / "tool" / "app" / "lock-entry-helper" / "app.py"
        if not module_path.exists():
            raise FileNotFoundError(f"找不到原锁班脚本: {module_path}")

        spec = importlib.util.spec_from_file_location("legacy_lock_entry_helper", module_path)
        if spec is None or spec.loader is None:
            raise RuntimeError("原锁班脚本加载失败。")

        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def parse_batch_with_legacy(self, raw_text: str) -> list[LockRecord]:
        records, _errors = self.legacy.parse_batch_input(raw_text, None)
        result: list[LockRecord] = []
        for record in records:
            leave_code = record.get("请假类型", "")
            leave_label = self.legacy.LEAVE_CODE_TO_NAME.get(leave_code, leave_code)
            if "-" in leave_label:
                leave_label = leave_label.split("-", 1)[1]
            result.append(
                LockRecord(
                    employee_id=record.get("员工号", ""),
                    employee_name=record.get("姓名", ""),
                    leave_type_code=leave_code,
                    leave_type_label=leave_label,
                    start_date=record.get("开始日期", ""),
                    end_date=record.get("结束日期", ""),
                    source_text="legacy-batch-parser",
                )
            )
        return result

    def execute(
        self,
        records: list[LockRecord],
        event_handler=None,
        input_provider=None,
    ) -> list[ExecutionItem]:
        self._prepare_browser(event_handler=event_handler)
        try:
            self._login_and_open_form(
                event_handler=event_handler,
                input_provider=input_provider,
            )
            return self._execute_records(
                records,
                event_handler=event_handler,
                input_provider=input_provider,
            )
        finally:
            self.close()

    def _prepare_browser(self, event_handler=None) -> None:
        self.close()
        self.playwright = sync_playwright().start()
        executable_path = (self.browser_settings.get("executable_path") or "").strip() or None
        headless = bool(self.browser_settings.get("headless", False))
        slow_mo_ms = int(self.browser_settings.get("slow_mo_ms", 0))

        self.browser = self.playwright.chromium.launch(
            headless=headless,
            executable_path=executable_path,
            slow_mo=slow_mo_ms,
        )
        self.context = self.browser.new_context()
        self.context.set_default_timeout(self.action_timeout_ms)
        self.context.set_default_navigation_timeout(self.action_timeout_ms)
        self.page = self.context.new_page()
        self.page.set_default_timeout(self.action_timeout_ms)
        self.page.set_default_navigation_timeout(self.action_timeout_ms)

    def _login_and_open_form(self, event_handler=None, input_provider=None) -> None:
        assert self.page is not None
        page = self.page
        quick_timeout_ms = min(self.action_timeout_ms, 10000)

        try:
            page.goto("https://ieb.csair.com/login")
            page.wait_for_load_state("networkidle")
            page.locator("#scanLogin").wait_for()
            page.locator("#scanLogin").click()
            self._emit_text("请扫码登录，登录完成后页面会自动继续。", event_handler=event_handler)
            page.wait_for_url("**/index/**")
            page.wait_for_load_state("networkidle")
            self._emit_text("登录成功。", event_handler=event_handler)
        except Exception as error:
            self._emit_text(f"自动登录流程没有走通：{error}", event_handler=event_handler)
            self._read_user_input(
                "正在等待登录。请在本机浏览器完成登录后，再回复一句继续：",
                input_provider=input_provider,
                context={"wait_type": "manual_login"},
            )

        try:
            if not self._try_open_form_page(timeout_ms=quick_timeout_ms, event_handler=event_handler):
                self._emit_text(
                    "登录后暂时还没进入录入页面，正在刷新后再试一次...",
                    event_handler=event_handler,
                )
                self._refresh_current_page(event_handler=event_handler)
            if not self._try_open_form_page(timeout_ms=quick_timeout_ms, event_handler=event_handler):
                raise RuntimeError("自动导航未成功到达非生产任务录入页面。")
            self._emit_text("已进入非生产任务录入页面。", event_handler=event_handler)
        except Exception as error:
            self._emit_text(f"自动导航没有走通：{error}", event_handler=event_handler)
            self._read_user_input(
                "正在等待进入“非生产任务录入”页面。请你在本机浏览器手动进入后，再回复一句继续：",
                input_provider=input_provider,
                context={"wait_type": "manual_navigation"},
            )
            if not self._is_form_ready():
                raise RuntimeError("手动处理后仍未检测到非生产任务录入页面。")

    def _execute_records(self, records: list[LockRecord], event_handler=None, input_provider=None) -> list[ExecutionItem]:
        assert self.page is not None
        page = self.page
        results: list[ExecutionItem] = []

        for index, record in enumerate(records, start=1):
            self._emit_text(
                f"[{index}/{len(records)}] 开始锁班：{record.display_text()}",
                event_handler=event_handler,
            )
            while True:
                try:
                    self.legacy.fill_form(
                        page,
                        record.employee_id,
                        record.leave_type_code,
                        record.start_date,
                        record.end_date,
                    )
                    self._fill_reason_field(record.reason, event_handler=event_handler)
                    success, conflict_info = self.legacy.submit_and_check(page)
                    if success:
                        self._emit_text("提交成功。", event_handler=event_handler)
                        results.append(ExecutionItem(record=record, status="success", message="提交成功"))
                        break

                    issue = conflict_info or "出现冲突"
                    if self.stop_on_conflict:
                        self._emit_text(
                            f"检测到冲突：{issue}。本次任务已停止，请处理后重新发起。",
                            event_handler=event_handler,
                        )
                        results.append(
                            ExecutionItem(record=record, status="failed", message=f"检测到冲突，任务已停止：{issue}")
                        )
                        return results

                    self._emit_text(
                        f"检测到冲突：{issue}。已记录本条冲突，继续处理下一条。",
                        event_handler=event_handler,
                    )
                    results.append(
                        ExecutionItem(record=record, status="failed", message=f"检测到冲突，已跳过当前条目：{issue}")
                    )
                    self._recover_after_conflict(event_handler=event_handler)
                    break
                except Exception as error:
                    self._emit_text(
                        f"执行失败：{error}。本次任务已停止，请检查后重新发起。",
                        event_handler=event_handler,
                    )
                    results.append(
                        ExecutionItem(record=record, status="failed", message=f"执行失败，任务已停止：{error}")
                    )
                    return results

        return results

    def _recover_after_conflict(self, event_handler=None) -> None:
        if not self._is_browser_usable():
            return

        assert self.page is not None
        try:
            self.legacy.go_back_to_form(self.page)
        except Exception as error:
            self._emit_text(
                f"冲突后返回表单时出现问题：{error}",
                event_handler=event_handler,
            )

    def _fill_reason_field(self, reason_text: str, event_handler=None) -> None:
        if not reason_text or not self._is_browser_usable():
            return

        assert self.page is not None
        try:
            self._emit_text("正在填写备注...", event_handler=event_handler)
            reason_input = self.page.locator("#lockReasonTxt")
            reason_input.wait_for(timeout=self.action_timeout_ms)
            reason_input.scroll_into_view_if_needed()
            reason_input.click()
            self.page.wait_for_timeout(100)
            reason_input.fill("")
            self.page.wait_for_timeout(100)
            reason_input.click()
            self.page.wait_for_timeout(100)
            reason_input.type(reason_text, delay=120)
        except Exception as error:
            raise RuntimeError(f"填写备注失败：{error}") from error

    def close(self) -> None:
        self.page = None
        self.context = None
        if self.browser is not None:
            self.browser.close()
            self.browser = None
        if self.playwright is not None:
            self.playwright.stop()
            self.playwright = None

    def _try_open_form_page(self, timeout_ms: int | None = None, event_handler=None) -> bool:
        assert self.page is not None
        page = self.page
        wait_timeout_ms = timeout_ms or self.action_timeout_ms

        try:
            self._emit_text("正在进入非生产任务录入页面...", event_handler=event_handler)
            page.goto("https://ieb.csair.com/index/index")
            page.wait_for_load_state("networkidle")
            page.get_by_text("运行管理").nth(1).wait_for(timeout=wait_timeout_ms)
            page.get_by_text("运行管理").nth(1).click()
            page.get_by_role("link", name="非生产任务").wait_for(timeout=wait_timeout_ms)
            page.get_by_role("link", name="非生产任务").click()
            page.get_by_role("link", name="非生产任务录入").wait_for(timeout=wait_timeout_ms)
            page.get_by_role("link", name="非生产任务录入").click()
            page.locator("#mainContent").wait_for(timeout=wait_timeout_ms)
            page.locator("#mainContent").click()
            page.wait_for_load_state("networkidle")
            return self._is_form_ready(timeout_ms=wait_timeout_ms)
        except Exception:
            return False

    def _refresh_current_page(self, event_handler=None) -> None:
        if not self._is_browser_usable():
            return

        assert self.page is not None
        try:
            self.page.reload(wait_until="networkidle", timeout=self.action_timeout_ms)
        except Exception as error:
            self._emit_text(
                f"页面刷新没有走通：{error}",
                event_handler=event_handler,
            )

    def _is_form_ready(self, timeout_ms: int | None = None) -> bool:
        if not self._is_browser_usable():
            return False

        assert self.page is not None
        wait_timeout_ms = timeout_ms or self.action_timeout_ms
        try:
            self.page.locator("#showIdshowNonproductionTaskImportPage").wait_for(timeout=wait_timeout_ms)
            self.page.locator("#lockStartTime").wait_for(timeout=wait_timeout_ms)
            self.page.locator("#lockEndTime").wait_for(timeout=wait_timeout_ms)
            return True
        except Exception:
            return False

    def _is_browser_usable(self) -> bool:
        if self.browser is None or self.page is None:
            return False
        try:
            return self.browser.is_connected() and not self.page.is_closed()
        except Exception:
            return False

    @staticmethod
    def _emit_text(text: str, event_handler=None) -> None:
        if event_handler:
            event_handler({"type": "text", "text": text})
            return
        print(text)

    @staticmethod
    def _read_user_input(prompt: str, input_provider=None, context: dict | None = None) -> str:
        if input_provider:
            return (input_provider(prompt, context or {}) or "").strip()
        try:
            return input(prompt).strip()
        except EOFError:
            return ""
