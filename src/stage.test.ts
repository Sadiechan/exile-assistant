import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import skills from "../data/skills.json";
import teyo from "./fixtures/teyo_build.json";
import type { SkillDb } from "./engine";
import { toPlanner, type GemDb, type PobBuild } from "./planner";
import { maxGemLevel, questSpiritAt, resistsAt, spiritPlan, spiritSkills, stageChecks } from "./stage";

describe("gem level", () => {
  it("follows the level requirement of each gem level", () => {
    expect(maxGemLevel(1)).toBe(1);
    expect(maxGemLevel(3)).toBe(2);
    expect(maxGemLevel(20)).toBe(6);
    expect(maxGemLevel(65)).toBe(15);
    expect(maxGemLevel(90)).toBe(20);
  });
});

describe("resists", () => {
  it("has no penalty in act 1", () => {
    const r = resistsAt({ act: 1, areaLevel: 5 });
    expect(r.penalty).toBe(0);
    expect(r.fromQuests.cold).toBe(10);
    expect(r.forZero).toEqual({ fire: 0, cold: 0, lightning: 0 });
    expect(r.forCap.cold).toBe(65);
  });
  it("adds 10% penalty per act and counts the quest rewards you passed", () => {
    const r = resistsAt({ act: 4, areaLevel: 45 });
    expect(r.penalty).toBe(-30);
    expect(r.fromQuests).toEqual({ fire: 10, cold: 10, lightning: 10 });
    expect(r.forZero.fire).toBe(20);
    expect(r.forCap.fire).toBe(95);
  });
  it("uses the endgame penalty in maps", () => {
    expect(resistsAt({ act: null, areaLevel: 70 }).penalty).toBe(-60);
  });
});

describe("spirit", () => {
  it("counts quest spirit", () => {
    expect(questSpiritAt({ act: 1, areaLevel: 5 })).toBe(0);
    expect(questSpiritAt({ act: 1, areaLevel: 11 })).toBe(30);
    expect(questSpiritAt({ act: 6, areaLevel: 62 })).toBe(100);
  });
  it("fits the cheapest skills first", () => {
    const list = [
      { name: "A", spirit: 30, level: 1 },
      { name: "B", spirit: 30, level: 40 },
      { name: "C", spirit: 60, level: 1 },
    ];
    expect(spiritPlan(list, 30, 50).use.map((s) => s.name)).toEqual(["A"]);
    expect(spiritPlan(list, 60, 50).use.map((s) => s.name)).toEqual(["A", "B"]);
  });
  it("finds the final build's spirit skills", () => {
    const p = toPlanner(teyo as PobBuild, gems as GemDb);
    const list = spiritSkills(p, gems as GemDb, skills as SkillDb);
    // Herald of Chayula comes from the ascendancy and costs no Spirit.
    expect(list.every((s) => s.spirit > 0)).toBe(true);
    expect(list.find((s) => s.name === "Herald of Chayula")).toBeUndefined();
  });
});

describe("stage checks", () => {
  it("warns when resists are negative", () => {
    const c = stageChecks({ level: 40, where: { act: 3, areaLevel: 40 }, mainSkill: "Spark", kind: "spell", spirit: [] });
    expect(c.map((x) => x.label)).toEqual(["Gem level", "Resists", "Gear"]);
    expect(c[0].text).toContain("Spark up to level 10");
    expect(c[1].tone).toBe("warn");
  });
});
