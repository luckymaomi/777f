import fs from "node:fs";

import { beforeAll, describe, expect, it } from "vitest";
import * as XLSXModule from "xlsx-js-style";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";
import { resolveFromRoot } from "../../helpers/paths.mjs";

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

describe("super-training-test merged-sheet scanner", () => {
  let context;
  let Utils;
  let Scanner;

  beforeAll(() => {
    context = loadBrowserScripts(
      [
        "tool/app/super-training-test/scripts/config.js",
        "tool/app/super-training-test/scripts/utils.js",
        "tool/app/super-training-test/scripts/scanner.js"
      ],
      { XLSX }
    );

    Utils = context.SuperTraining.Utils;
    Scanner = context.SuperTraining.Scanner;
  });

  it("recognizes a merged project sheet and splits recorded vs pending rows", () => {
    const workbook = createWorkbook([
      [
        "人员信息表",
        createSheet([
          ["序号", "员工号", "姓名", "应急训练"],
          [1, 100001, "甲", Utils.makeDate(2026, 3, 31)]
        ])
      ],
      [
        "CRM",
        createSheet([
          ["序号", "员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入"],
          [1, 999999, "样本", "CRM", Utils.makeDate(2026, 1, 1), Utils.makeDate(2026, 1, 2), "是"]
        ])
      ],
      [
        "应急训练",
        createSheet([
          ["序号", "员工号", "姓名", "项目名称", "培训开始日期", "培训结束日期", "培训信息是否录入", "训练类型", "考试类型", "锁班情况", "教员", "是否参加", "备注", "有效期"],
          [1, "100001", "甲", "应急训练", Utils.makeDate(2026, 1, 19), Utils.makeDate(2026, 1, 20), "是", "正常复训", "", "已锁", "", "是", "", ""],
          [2, "100002", "乙", "应急训练", Utils.makeDate(2026, 2, 19), Utils.makeDate(2026, 2, 20), "否", "正常复训", "", "待锁", "教员甲", "", "模板备注", ""],
          [3, "100003", "丙", "应急训练", Utils.makeDate(2026, 2, 26), Utils.makeDate(2026, 2, 27), "", "补训", "", "待锁", "教员乙", "", "", ""]
        ])
      ]
    ]);

    const analysis = Scanner.analyzeWorkbook(workbook);
    const project = analysis.projectMap.get("应急训练");

    expect(analysis.peopleInfo.name).toBe("人员信息表");
    expect(analysis.projects.map((item) => item.canonical)).toEqual(["应急训练"]);
    expect(project.sheetName).toBe("应急训练");
    expect(project.peopleHeader).toBe("应急训练");
    expect(project.recordedRowCount).toBe(1);
    expect(project.pendingRowCount).toBe(2);
    expect(project.recordedInfo.rows.map((row) => row.rowNumber)).toEqual([2]);
    expect(project.pendingInfo.rows.map((row) => row.rowNumber)).toEqual([3, 4]);
    expect(project.recordedMonths).toEqual(["2026-01"]);
    expect(project.pendingMonths).toEqual(["2026-02"]);
    expect(analysis.availableMonths).toEqual(["2026-01", "2026-02"]);
    expect(project.pendingDefaultsByMonth.get("2026-02")["训练类型"]).toBe("正常复训");
    expect(project.pendingSessionsByMonth.get("2026-02")).toHaveLength(2);
  });

  it("recognizes the real workbook merged sheets and row counts", () => {
    const workbookName = fs.readdirSync(resolveFromRoot()).find((name) => name.endsWith(".xlsx"));
    if (!workbookName) {
      return;
    }

    const workbook = XLSX.readFile(resolveFromRoot(workbookName), {
      cellDates: false,
      cellFormula: true,
      cellNF: true,
      cellStyles: true
    });

    const analysis = Scanner.analyzeWorkbook(workbook);

    expect(analysis.peopleInfo.name).toBe("人员信息表");
    expect(analysis.sheetNames).toEqual([
      "人员信息表",
      "CRM",
      "应急训练",
      "危险品",
      "航空安保",
      "飞行作风",
      "英语能力",
      "汉语能力"
    ]);
    expect(analysis.projects.map((project) => project.canonical)).toEqual([
      "应急训练",
      "危险品",
      "航空安保",
      "飞行作风",
      "英语能力",
      "汉语能力"
    ]);
    expect(analysis.projectMap.has("疲劳管理")).toBe(false);
    expect(analysis.projectMap.get("应急训练").recordedRowCount).toBe(33);
    expect(analysis.projectMap.get("应急训练").pendingRowCount).toBe(34);
    expect(analysis.projectMap.get("危险品").recordedRowCount).toBe(17);
    expect(analysis.projectMap.get("危险品").pendingRowCount).toBe(55);
    expect(analysis.projectMap.get("航空安保").recordedRowCount).toBe(45);
    expect(analysis.projectMap.get("航空安保").pendingRowCount).toBe(72);
    expect(analysis.projectMap.get("飞行作风").recordedRowCount).toBe(24);
    expect(analysis.projectMap.get("飞行作风").pendingRowCount).toBe(104);
    expect(analysis.projectMap.get("英语能力").recordedRowCount).toBe(20);
    expect(analysis.projectMap.get("英语能力").pendingRowCount).toBe(23);
    expect(analysis.projectMap.get("汉语能力").recordedRowCount).toBe(4);
    expect(analysis.projectMap.get("汉语能力").pendingRowCount).toBe(2);
  });
});
