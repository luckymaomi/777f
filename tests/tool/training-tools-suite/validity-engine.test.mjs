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
          ["项目名称", "规则类型", "有效期数值", "有效期单位", "保护期天数", "基准月浮动月数", "到期取整方式", "是否启用", "备注"],
          ["应急训练", "基准月", 24, "日历月", 0, 1, "月底", "是", ""],
          ["航空安保", "最新日期", 24, "日历月", 0, 0, "月底", "是", ""]
        ]
      },
      {
        name: "培训表",
        rows: [
          ["员工号", "姓名", "项目名称", "培训结束日期", "培训信息是否录入"],
          [1001, "张三", "应急训练", "2026-02-15", "是"],
          [1002, "李四", "航空安保", "2026-12-01", "是"],
          [1002, "李四", "航空安保", "2026-01-01", "是"],
          [1003, "王五", "应急训练", "2023-01-15", "是"],
          [1004, "赵六", "应急训练", "2026-03-20", "否"]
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
});
