import { beforeAll, describe, expect, it } from "vitest";
import * as XLSXModule from "xlsx-js-style";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";

const XLSX = XLSXModule.default || XLSXModule;

function createWorkbook(sheets) {
  return {
    SheetNames: sheets.map(([sheetName]) => sheetName),
    Sheets: Object.fromEntries(sheets)
  };
}

function createSheet(rows) {
  return XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
}

describe("super-training-test merged-sheet flows", () => {
  let context;
  let Utils;
  let Scanner;
  let Validity;
  let Schedule;
  let GeneratedSheet;

  beforeAll(() => {
    context = loadBrowserScripts(
      [
        "tool/app/super-training-test/scripts/config.js",
        "tool/app/super-training-test/scripts/utils.js",
        "tool/app/super-training-test/scripts/scanner.js",
        "tool/app/super-training-test/scripts/rule-engine.js",
        "tool/app/super-training-test/scripts/validity.js",
        "tool/app/super-training-test/scripts/schedule.js",
        "tool/app/super-training-test/scripts/generated-sheet.js"
      ],
      { XLSX }
    );

    Utils = context.SuperTraining.Utils;
    Scanner = context.SuperTraining.Scanner;
    Validity = context.SuperTraining.Validity;
    Schedule = context.SuperTraining.Schedule;
    GeneratedSheet = context.SuperTraining.GeneratedSheet;
  });

  it("updates validity from merged-sheet recorded rows only", () => {
    const workbook = createWorkbook([
      [
        "人员信息表",
        createSheet([
          ["序号", "员工号", "姓名", "应急训练"],
          [1, "100001", "甲", Utils.makeDate(2026, 3, 31)]
        ])
      ],
      [
        "应急训练",
        createSheet([
          ["序号", "员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入", "训练类型", "考试类型", "锁班情况", "教员", "是否参加", "备注", "有效期"],
          [1, "100001", "甲", "应急训练", Utils.makeDate(2026, 2, 15), Utils.makeDate(2026, 3, 15), "是", "正常复训", "", "已锁", "", "是", "", ""],
          [2, "100001", "甲", "应急训练", Utils.makeDate(2026, 2, 20), Utils.makeDate(2026, 2, 20), "否", "正常复训", "", "待锁", "", "", "模板备注", ""]
        ])
      ]
    ]);

    const analysis = Scanner.analyzeWorkbook(workbook);
    const result = Validity.buildValidityUpdate(workbook, analysis, ["应急训练"], "2026-02");

    expect(result.detailColumns).toEqual(["项目", "项目 sheet", "项目行号", "员工号", "姓名", "旧有效期", "新有效期", "判断", "处理结果", "说明"]);
    expect(result.detailRows).toHaveLength(1);
    expect(result.detailRows[0].sheetName).toBe("应急训练");
    expect(result.detailRows[0].rowNumber).toBe(2);
    expect(result.detailRows[0].result).toBe("已更新");
    expect(result.updatedRecords).toHaveLength(1);
    expect(result.updatedRowMap.has(2)).toBe(true);
    expect(Utils.formatDate(workbook.Sheets["人员信息表"].D2.v)).toBe("2028-03-31");
  });

  it("builds schedule and generated sheets from merged-sheet pending rows", () => {
    const dangerHeaders = ["序号", "员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入", "训练类型", "锁班情况", "教员", "是否参加", "备注", "有效期"];
    const projectSheet = createSheet([
      dangerHeaders,
      [1, "299999", "历史样本", "危险品", Utils.makeDate(2026, 1, 30), Utils.makeDate(2026, 1, 30), "是", "复训", "已锁", "周恽", "是", "机长", ""],
      [2, "100001", "甲", "危险品", Utils.makeDate(2026, 3, 20), Utils.makeDate(2026, 3, 20), "否", "复训", "待锁", "周恽", "是", "模板备注", ""],
      [3, "100003", "丙", "危险品", Utils.makeDate(2026, 3, 25), Utils.makeDate(2026, 3, 25), "否", "复训", "待锁", "周恽", "是", "第二模板", ""]
    ]);
    projectSheet["!cols"] = dangerHeaders.map(() => ({ wch: 14 }));

    const workbook = createWorkbook([
      [
        "人员信息表",
        createSheet([
          ["序号", "员工号", "姓名", "危险品"],
          [1, "100001", "甲", Utils.makeDate(2026, 4, 10)],
          [2, "100002", "乙", Utils.makeDate(2026, 8, 10)]
        ])
      ],
      ["危险品", projectSheet]
    ]);

    const analysis = Scanner.analyzeWorkbook(workbook);
    const result = Schedule.buildSchedulePlan(
      analysis,
      ["危险品"],
      Utils.makeDate(2026, 3, 1),
      Utils.makeDate(2026, 3, 31)
    );

    expect(result.detailRows).toHaveLength(1);
    expect(result.detailRows[0]).toMatchObject({
      projectName: "危险品",
      employeeId: "100001",
      name: "甲",
      startDate: "2026-03-20",
      endDate: "2026-03-20",
      status: "命中窗口"
    });
    expect(result.projectSheets).toHaveLength(1);
    expect(result.projectSheets[0].headers).toEqual(dangerHeaders);
    expect(result.projectSheets[0].records[0].pendingDefaults["训练类型"]).toBe("复训");
    expect(result.projectSheets[0].records[0].remark).toContain("模板备注");

    const createdSheetNames = GeneratedSheet.attachGeneratedSheets(workbook, result, ["2026-03"]);
    const generatedSheet = workbook.Sheets[createdSheetNames[0]];

    expect(createdSheetNames).toEqual(["危险品预排（生成）"]);
    expect(generatedSheet["!cols"]).toEqual(projectSheet["!cols"]);
    expect(generatedSheet.B2.v).toBe(100001);
    expect(Utils.formatDate(generatedSheet.E2.v)).toBe("2026-03-20");
    expect(Utils.formatDate(generatedSheet.F2.v)).toBe("2026-03-20");
    expect(generatedSheet.G2.v).toBe("否");
    expect(generatedSheet.H2.v).toBe("复训");
    expect(generatedSheet.L2.v).toContain("模板备注");
  });

  it("updates validity correctly when merged-sheet headers are reordered", () => {
    const workbook = createWorkbook([
      [
        "人员信息表",
        createSheet([
          ["姓名", "序号", "应急训练", "员工号"],
          ["甲", 1, Utils.makeDate(2026, 3, 31), "100001"]
        ])
      ],
      [
        "应急训练",
        createSheet([
          ["备注", "培训信息是否录入", "培训结束日期", "项目名称", "姓名", "培训开始日期", "员工号", "序号", "有效期"],
          ["", "是", Utils.makeDate(2026, 3, 15), "应急训练", "甲", Utils.makeDate(2026, 2, 15), "100001", 1, ""]
        ])
      ]
    ]);

    const analysis = Scanner.analyzeWorkbook(workbook);
    const result = Validity.buildValidityUpdate(workbook, analysis, ["应急训练"], "2026-02");

    expect(result.detailRows).toHaveLength(1);
    expect(result.detailRows[0].result).toBe("已更新");
    expect(Utils.formatDate(workbook.Sheets["人员信息表"].C2.v)).toBe("2028-03-31");
  });
});
