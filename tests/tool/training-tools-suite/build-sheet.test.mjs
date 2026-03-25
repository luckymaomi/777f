import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";

describe("training-tools-suite buildSheet", () => {
  let context;
  let TrainingTools;

  beforeAll(() => {
    context = loadBrowserScripts(
      ["tool/app/training-tools-suite/scripts/core.js"],
      { XLSX }
    );
    TrainingTools = context.TrainingTools;
  });

  it("applies center alignment to all cells and yyyy/mm/dd to date columns", () => {
    const rows = [
      ["姓名", "培训结束日期", "状态"],
      ["张三", "2026/03/31", "已更新"]
    ];

    const sheet = TrainingTools.buildSheet(rows, { dateHeaders: ["培训结束日期"] });

    expect(sheet["A2"].s.alignment.horizontal).toBe("center");
    expect(sheet["A2"].s.alignment.vertical).toBe("center");
    expect(sheet["B2"].s.alignment.horizontal).toBe("center");
    expect(sheet["B2"].s.alignment.vertical).toBe("center");
    expect(sheet["B2"].z).toBe("yyyy/mm/dd");
    expect(sheet["!cols"]).toHaveLength(3);
  });

  it("exposes output filename and style helpers used by export buttons", () => {
    expect(typeof TrainingTools.buildOutputFileName).toBe("function");
    expect(typeof TrainingTools.mergeStyle).toBe("function");
    expect(TrainingTools.buildOutputFileName("培训表.xlsx", "更新结果")).toMatch(/^培训表_更新结果_\d{8}_\d{6}\.xlsx$/);
  });
});
