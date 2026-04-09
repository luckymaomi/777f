import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";

function buildWorkbook(sheets) {
  const workbook = XLSX.utils.book_new();
  sheets.forEach(({ name, rows }) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  });
  return workbook;
}

describe("training-tools-suite schedule engine", () => {
  let context;
  let TrainingTools;

  beforeAll(() => {
    context = loadBrowserScripts(
      [
        "tool/app/training-tools-suite/scripts/core.js",
        "tool/app/training-tools-suite/scripts/rule-engine.js",
        "tool/app/training-tools-suite/scripts/schedule-engine.js"
      ],
      { XLSX }
    );
    TrainingTools = context.TrainingTools;
  });

  it("uses stage-range screening rules and three-month-window urgency tiers", () => {
    const ruleWorkbook = buildWorkbook([
      {
        name: "规则表",
        rows: [
          ["项目名称", "规则类型", "有效期数值", "有效期单位", "基准月浮动月数", "到期取整方式", "是否启用", "备注"],
          ["危险品", "3个月窗口（截止到前一日）", 2, "年", 0, "当日", "是", ""],
          ["航空安保", "最新日期", 24, "日历月", 0, "月底", "是", ""]
        ]
      }
    ]);

    const validityWorkbook = buildWorkbook([
      {
        name: "有效期表",
        rows: [
          ["员工号", "姓名", "危险品", "航空安保"],
          [1001, "张三", "2026-04-10", "2026-06-30"],
          [1002, "李四", "2026-03-20", "2026-03-15"],
          [1003, "王五", "2026-02-20", "2026-05-31"],
          [1004, "赵六", "abc", "2026-05-31"],
          [1005, "钱七", "2026-08-31", "2026-08-31"]
        ]
      }
    ]);

    const hazardResult = TrainingTools.buildScheduleResult(
      ruleWorkbook,
      validityWorkbook,
      "危险品",
      new Date(2026, 0, 1, 12, 0, 0, 0),
      new Date(2026, 0, 31, 12, 0, 0, 0)
    );

    expect(hazardResult.stats.checked).toBe(5);
    expect(hazardResult.stats.schedule).toBe(3);
    expect(hazardResult.stats.expired).toBe(0);
    expect(hazardResult.stats.windowHits).toBe(3);
    expect(hazardResult.stats.stageDue).toBe(0);
    expect(hazardResult.stats.priority30).toBe(1);
    expect(hazardResult.stats.priority60).toBe(1);
    expect(hazardResult.stats.priority90).toBe(1);
    expect(hazardResult.stats.missingExpiry).toBe(1);
    expect(hazardResult.stats.ignored).toBe(1);
    expect(hazardResult.windowRows.map((row) => row.priorityLabel)).toEqual([
      "30天内到期",
      "60天内到期",
      "90天内到期"
    ]);

    const securityResult = TrainingTools.buildScheduleResult(
      ruleWorkbook,
      validityWorkbook,
      "航空安保",
      new Date(2026, 2, 1, 12, 0, 0, 0),
      new Date(2026, 2, 31, 12, 0, 0, 0)
    );

    expect(securityResult.stats.stageDue).toBe(1);
    expect(securityResult.stageDueRows[0].status).toBe("本阶段到期");
    expect(securityResult.stageDueRows[0].priorityLabel).toBe("本阶段到期");
    expect(securityResult.stats.expired).toBe(0);
    expect(securityResult.stats.windowHits).toBe(0);

    const rule = TrainingTools.readRuleWorkbook(ruleWorkbook).ruleMap.get("航空安保");
    const workbook = TrainingTools.buildScheduleWorkbook(securityResult, rule);
    expect(workbook.SheetNames).toEqual(["摘要", "已过期", "命中窗口", "本阶段到期", "缺少旧有效期", "未命中窗口"]);
  });

  it("treats dangerous goods and language exams with the new three-calendar-month stage windows", () => {
    const ruleWorkbook = buildWorkbook([
      {
        name: "规则表",
        rows: [
          ["项目名称", "规则类型", "有效期数值", "有效期单位", "基准月浮动月数", "到期取整方式", "是否启用", "备注"],
          ["危险品", "3个月窗口（截止到前一日）", 2, "年", 0, "当日", "是", ""],
          ["英语能力", "3个月窗口", 3, "年", 0, "当日", "是", ""]
        ]
      }
    ]);

    const validityWorkbook = buildWorkbook([
      {
        name: "有效期表",
        rows: [
          ["员工号", "姓名", "危险品", "英语能力"],
          [3001, "甲", "2027-06-15", "2027-06-15"],
          [3002, "乙", "2027-06-15", "2027-06-15"],
          [3003, "丙", "2027-06-15", "2027-06-15"]
        ]
      }
    ]);

    const hazardResult = TrainingTools.buildScheduleResult(
      ruleWorkbook,
      validityWorkbook,
      "危险品",
      new Date(2027, 5, 15, 12, 0, 0, 0),
      new Date(2027, 5, 30, 12, 0, 0, 0)
    );

    expect(hazardResult.stats.expired).toBe(3);
    expect(hazardResult.stats.windowHits).toBe(0);

    const languageResult = TrainingTools.buildScheduleResult(
      ruleWorkbook,
      validityWorkbook,
      "英语能力",
      new Date(2027, 5, 15, 12, 0, 0, 0),
      new Date(2027, 5, 30, 12, 0, 0, 0)
    );

    expect(languageResult.stats.expired).toBe(0);
    expect(languageResult.stats.windowHits).toBe(3);
    expect(languageResult.windowRows.every((row) => row.windowStart === "2027-03-15")).toBe(true);
    expect(languageResult.windowRows.every((row) => row.windowEnd === "2027-06-15")).toBe(true);
  });
});
