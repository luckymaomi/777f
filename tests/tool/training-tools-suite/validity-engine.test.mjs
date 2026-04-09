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

describe("training-tools-suite validity engine", () => {
  let context;
  let TrainingTools;

  beforeAll(() => {
    context = loadBrowserScripts(
      [
        "tool/app/training-tools-suite/scripts/core.js",
        "tool/app/training-tools-suite/scripts/rule-engine.js",
        "tool/app/training-tools-suite/scripts/validity-engine.js"
      ],
      { XLSX }
    );
    TrainingTools = context.TrainingTools;
  });

  it("mirrors super-training-test update result categories when processing a training workbook", () => {
    const trainingWorkbook = buildWorkbook([
      {
        name: "规则表",
        rows: [
          ["项目名称", "规则类型", "有效期数值", "有效期单位", "基准月浮动月数", "到期取整方式", "是否启用", "备注"],
          ["应急训练", "基准月", 24, "日历月", 1, "月底", "是", ""],
          ["航空安保", "最新日期", 24, "日历月", 0, "月底", "是", ""]
        ]
      },
      {
        name: "培训表",
        rows: [
          ["员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入"],
          [1001, "张三", "应急训练", "2026-02-15", "2026-03-15", "是"],
          [1002, "李四", "航空安保", "2026-12-01", "2026-12-05", "是"],
          [1002, "李四", "航空安保", "2026-01-01", "2026-01-03", "是"],
          [1003, "王五", "应急训练", "2023-01-15", "2023-01-18", "是"],
          [1004, "赵六", "应急训练", "2026-03-20", "2026-03-22", "否"]
        ]
      }
    ]);

    const validityWorkbook = buildWorkbook([
      {
        name: "有效期表",
        rows: [
          ["员工号", "姓名", "应急训练", "航空安保"],
          [1001, "张三", "2026-03-31", ""],
          [1002, "李四", "", "2028-12-31"],
          [1003, "王五", "", ""],
          [1004, "赵六", "2026-06-30", ""]
        ]
      }
    ]);

    const result = TrainingTools.buildValidityUpdate(trainingWorkbook, validityWorkbook, {
      today: new Date(2026, 2, 23, 12, 0, 0, 0)
    });

    expect(result.stats.recordsTotal).toBe(5);
    expect(result.stats.matched).toBe(4);
    expect(result.stats.updated).toBe(1);
    expect(result.stats.unchanged).toBe(1);
    expect(result.stats.rollback).toBe(1);
    expect(result.stats.invalid).toBe(1);
    expect(result.stats.skipped).toBe(1);
    expect(result.previewRows.map((row) => row.result)).toEqual([
      "更新无效",
      "有效期回退",
      "已更新",
      "不变"
    ]);
    expect(TrainingTools.formatDate(result.updatedRows[0][2])).toBe("2028-03-31");
    expect(TrainingTools.formatDate(TrainingTools.parseDate(result.updatedRows[1][3]))).toBe("2028-12-31");

    const workbook = TrainingTools.buildValidityResultWorkbook(result);
    expect(workbook.SheetNames).toEqual(["摘要", "更新预览", "跳过记录", "更新后有效期表"]);
  });

  it("uses the new three-calendar-month renewal windows for dangerous goods and language exams", () => {
    const trainingWorkbook = buildWorkbook([
      {
        name: "规则表",
        rows: [
          ["项目名称", "规则类型", "有效期数值", "有效期单位", "基准月浮动月数", "到期取整方式", "是否启用", "备注"],
          ["危险品", "3个月窗口（截止到前一日）", 2, "年", 0, "当日", "是", ""],
          ["英语能力", "3个月窗口", 3, "年", 0, "当日", "是", ""],
          ["汉语能力", "3个月窗口", 6, "年", 0, "当日", "是", ""]
        ]
      },
      {
        name: "培训表",
        rows: [
          ["员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入"],
          [2001, "甲", "危险品", "2027-03-15", "2027-03-20", "是"],
          [2002, "乙", "危险品", "2027-06-15", "2027-06-18", "是"],
          [2003, "丙", "英语能力", "2027-06-15", "2027-06-18", "是"],
          [2004, "丁", "汉语能力", "2027-05-20", "2027-05-22", "是"]
        ]
      }
    ]);

    const validityWorkbook = buildWorkbook([
      {
        name: "有效期表",
        rows: [
          ["员工号", "姓名", "危险品", "英语能力", "汉语能力"],
          [2001, "甲", "2027-06-15", "", ""],
          [2002, "乙", "2027-06-15", "", ""],
          [2003, "丙", "", "2027-06-15", ""],
          [2004, "丁", "", "", "2027-06-15"]
        ]
      }
    ]);

    const result = TrainingTools.buildValidityUpdate(trainingWorkbook, validityWorkbook, {
      today: new Date(2026, 0, 1, 12, 0, 0, 0)
    });
    const previewByName = new Map(result.previewRows.map((row) => [row.name, row]));

    expect(TrainingTools.formatDate(result.updatedRows[0][2])).toBe("2029-06-15");
    expect(TrainingTools.formatDate(result.updatedRows[1][2])).toBe("2029-06-15");
    expect(TrainingTools.formatDate(result.updatedRows[2][3])).toBe("2030-06-15");
    expect(TrainingTools.formatDate(result.updatedRows[3][4])).toBe("2033-06-15");

    expect(previewByName.get("甲").judgement).toBe("命中窗口");
    expect(previewByName.get("乙").judgement).toBe("超期");
    expect(previewByName.get("丙").judgement).toBe("命中窗口");
    expect(previewByName.get("丁").judgement).toBe("命中窗口");
  });

  it("matches shuffled rule, training, and validity headers by header name instead of column order", () => {
    const trainingWorkbook = buildWorkbook([
      {
        name: "规则表",
        rows: [
          ["备注", "是否启用", "规则类型", "项目名称", "到期取整方式", "有效期单位", "基准月浮动月数", "有效期数值"],
          ["", "是", "3个月窗口", "英语能力", "当日", "年", 0, 3]
        ]
      },
      {
        name: "培训表",
        rows: [
          ["培训信息是否录入", "项目名称", "培训结束日期", "姓名", "培训开始日期", "员工号"],
          ["是", "英语能力", "2027-06-18", "丙", "2027-06-15", 2003]
        ]
      }
    ]);

    const validityWorkbook = buildWorkbook([
      {
        name: "有效期表",
        rows: [
          ["英语能力", "姓名", "员工号"],
          ["2027-06-15", "丙", 2003]
        ]
      }
    ]);

    const result = TrainingTools.buildValidityUpdate(trainingWorkbook, validityWorkbook, {
      today: new Date(2026, 0, 1, 12, 0, 0, 0)
    });

    expect(result.previewRows).toHaveLength(1);
    expect(result.previewRows[0].judgement).toBe("命中窗口");
    expect(TrainingTools.formatDate(result.updatedRows[0][0])).toBe("2030-06-15");
  });
});
