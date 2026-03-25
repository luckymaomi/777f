import { beforeAll, describe, expect, it } from "vitest";

import { loadBrowserScripts } from "../../helpers/browser-context.mjs";

describe("super-training-test rule engine", () => {
  let context;
  let Config;
  let Utils;
  let RuleEngine;

  beforeAll(() => {
    context = loadBrowserScripts([
      "tool/app/super-training-test/scripts/config.js",
      "tool/app/super-training-test/scripts/utils.js",
      "tool/app/super-training-test/scripts/rule-engine.js"
    ]);
    Config = context.SuperTraining.Config;
    Utils = context.SuperTraining.Utils;
    RuleEngine = context.SuperTraining.RuleEngine;
  });

  it("keeps the original base month when training lands inside the base-month window", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "应急训练");
    const trainingDate = Utils.makeDate(2026, 2, 15);
    const oldExpiry = Utils.makeDate(2026, 3, 31);

    const result = RuleEngine.computeExpiry(rule, trainingDate, oldExpiry);

    expect(Utils.formatDate(result.newExpiry)).toBe("2028-03-31");
    expect(result.reason).toContain("基准月窗口");
  });

  it("uses the old expiry anchor inside the 90-day protection window", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "危险品");
    const trainingDate = Utils.makeDate(2026, 7, 1);
    const oldExpiry = Utils.makeDate(2026, 8, 27);

    const result = RuleEngine.computeExpiry(rule, trainingDate, oldExpiry);

    expect(Utils.formatDate(result.newExpiry)).toBe("2028-08-27");
    expect(result.reason).toContain("90 天保护窗口");
  });

  it("recalculates from the current training date outside the 90-day protection window", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "危险品");
    const trainingDate = Utils.makeDate(2026, 3, 15);
    const oldExpiry = Utils.makeDate(2026, 8, 27);

    const result = RuleEngine.computeExpiry(rule, trainingDate, oldExpiry);

    expect(Utils.formatDate(result.newExpiry)).toBe("2028-03-15");
    expect(result.reason).toContain("90 天保护窗口");
  });

  it("marks window projects as schedule candidates when the stage overlaps the window", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "危险品");
    const oldExpiry = Utils.makeDate(2026, 4, 10);
    const stageStart = Utils.makeDate(2026, 3, 15);
    const stageEnd = Utils.makeDate(2026, 3, 31);

    const result = RuleEngine.classifyScheduleStageStatus(rule, stageStart, stageEnd, oldExpiry);

    expect(result.status).toBe("命中窗口");
    expect(result.include).toBe(true);
  });

  it("marks no-window projects inside the selected stage as due this stage", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "航空安保");
    const oldExpiry = Utils.makeDate(2026, 4, 18);
    const stageStart = Utils.makeDate(2026, 4, 1);
    const stageEnd = Utils.makeDate(2026, 4, 30);

    const result = RuleEngine.classifyScheduleStageStatus(rule, stageStart, stageEnd, oldExpiry);

    expect(result.status).toBe("本阶段到期");
    expect(result.include).toBe(true);
  });

  it("marks rows as expired when the selected stage starts after the current expiry", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "航空安保");
    const oldExpiry = Utils.makeDate(2026, 4, 18);
    const stageStart = Utils.makeDate(2026, 4, 19);
    const stageEnd = Utils.makeDate(2026, 4, 30);

    const result = RuleEngine.classifyScheduleStageStatus(rule, stageStart, stageEnd, oldExpiry);

    expect(result.status).toBe("已过期");
    expect(result.include).toBe(true);
  });

  it("classifies 90-day projects into 90 / 60 / 30 day urgency tiers", () => {
    const rule = Config.PROJECT_RULES.find((item) => item.canonical === "危险品");
    const oldExpiry = Utils.makeDate(2026, 4, 10);

    const within90 = RuleEngine.classifyScheduleUrgency(
      rule,
      Utils.makeDate(2026, 1, 1),
      Utils.makeDate(2026, 1, 31),
      oldExpiry,
      "命中窗口"
    );
    const within60 = RuleEngine.classifyScheduleUrgency(
      rule,
      Utils.makeDate(2026, 2, 1),
      Utils.makeDate(2026, 2, 28),
      oldExpiry,
      "命中窗口"
    );
    const within30 = RuleEngine.classifyScheduleUrgency(
      rule,
      Utils.makeDate(2026, 3, 1),
      Utils.makeDate(2026, 3, 31),
      oldExpiry,
      "命中窗口"
    );

    expect(within90.label).toBe("90天内到期");
    expect(within60.label).toBe("60天内到期");
    expect(within30.label).toBe("30天内到期");
  });
});
