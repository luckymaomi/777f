import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";

describe("super-training-test update report sheet", () => {
  let context;
  let Config;
  let Utils;
  let ReportSheet;

  beforeAll(() => {
    context = loadBrowserScripts(
      [
        "tool/app/super-training-test/scripts/config.js",
        "tool/app/super-training-test/scripts/utils.js",
        "tool/app/super-training-test/scripts/report-sheet.js"
      ],
      { XLSX }
    );

    Config = context.SuperTraining.Config;
    Utils = context.SuperTraining.Utils;
    ReportSheet = context.SuperTraining.ReportSheet;
  });

  it("keeps only updated people and forces highlighted project cells to yyyy/mm/dd", () => {
    const headers = ["序号", "员工号", "姓名", "分部", "技术信息", "熟练检查", "应急训练"];
    const rows = [
      headers,
      [1, 100001, "甲", "一分部", "777", Utils.makeDate(2026, 6, 30), Utils.makeDate(2026, 3, 31)],
      [2, 100002, "乙", "二分部", "777", Utils.makeDate(2026, 7, 31), Utils.makeDate(2028, 3, 31)]
    ];

    const peopleSheet = XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
    peopleSheet["!cols"] = headers.map(() => ({ wch: 12 }));
    peopleSheet["G3"] = {
      ...peopleSheet["G3"],
      t: "d",
      v: Utils.makeDate(2028, 3, 31),
      z: "m/d/yyyy h:mm:ss",
      w: "2028/3/31 12:00:43",
      s: { numFmt: "m/d/yyyy h:mm:ss" }
    };

    const workbook = {
      SheetNames: ["人员信息表"],
      Sheets: {
        人员信息表: peopleSheet
      }
    };

    const analysis = {
      peopleInfo: {
        name: "人员信息表",
        sheet: peopleSheet,
        headers,
        rows: [
          { rowNumber: 2, cells: rows[1] },
          { rowNumber: 3, cells: rows[2] }
        ]
      }
    };

    const updateResult = {
      summaryText: "测试摘要",
      updatedRowMap: new Map([
        [
          3,
          {
            rowNumber: 3,
            employeeId: "100002",
            name: "乙",
            columns: new Set([6]),
            records: []
          }
        ]
      ])
    };

    ReportSheet.attachUpdateReportSheet(workbook, analysis, updateResult, ["应急训练"], ["2026-02"]);

    const reportSheet = workbook.Sheets[Config.REPORT_SHEET_NAME];

    expect(workbook.SheetNames[0]).toBe(Config.REPORT_SHEET_NAME);
    expect(reportSheet["!autofilter"].ref).toBe("A1:G2");
    expect(reportSheet["C2"].v).toBe("乙");
    expect(reportSheet["C3"]).toBeUndefined();
    expect(reportSheet["G2"].z).toBe("yyyy/mm/dd");
    expect(reportSheet["G2"].s.numFmt).toBe("yyyy/mm/dd");
    expect(reportSheet["G2"].s.alignment.horizontal).toBe("center");
    expect(reportSheet["G2"].s.alignment.vertical).toBe("center");
    expect(reportSheet["G2"].s.fill.fgColor.rgb).toBe("F5222D");
    expect(reportSheet["G2"].w).toBeUndefined();
  });
});

