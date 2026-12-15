import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import skills from "../data/skills.json";
import teyo from "./fixtures/teyo_build.json";
import { canSupport, levelingPlan, profileOf, recommend, socketsAt, typesMatch, type SkillDb } from "./engine";
import { toPlanner, type GemDb, type PobBuild } from "./planner";

const db = gems as GemDb;
const sk = skills as SkillDb;
const byName = (name: string) => Object.values(sk).find((s) => s.name === name)!;

describe("typesMatch", () => {
  const t = new Set(["Attack", "Hit", "Projectile"]);
  it.each([
    [["Attack"], true],
    [["Spell"], false],
    [["Attack", "Hit", "AND"], true],
    [["Spell", "Projectile", "OR"], true],
    [["Spell", "NOT"], true],
    [["Attack", "Melee", "AND"], false],
    [["Melee", "Spell"], false],
    [["Melee", "Hit"], true],
  ])("%j", (expr, want) => {
    expect(typesMatch(expr as string[], t)).toBe(want);
  });
});

describe("canSupport", () => {
  it("uses PoB's require and exclude types", () => {
    expect(canSupport(byName("Execute III"), byName("Ethereal Knives"))).toBe(true);
    expect(canSupport(byName("Precision I"), byName("Ethereal Knives"))).toBe(false);
    expect(canSupport(byName("Fork"), byName("Ethereal Knives"))).toBe(true);
  });
});

describe("socketsAt", () => {
  it("follows Jeweller's Orb drop levels", () => {
    expect([1, 24, 25, 44, 45, 64, 65].map(socketsAt)).toEqual([2, 2, 3, 3, 4, 4, 5]);
  });
});

describe("Teyo's Monk without a guide", () => {
  const planner = toPlanner(teyo as PobBuild, db);
  const prof = profileOf(planner, db);

  it("reads the profile from the final skills", () => {
    expect(prof.kind).toBe("attack");
    expect(prof.weapons[0]).toBe("Dagger");
    expect(prof.attribute).toBe("dex");
    expect(prof.damage.get("physical")).toBeGreaterThan(0);
    expect(prof.damage.get("chaos")).toBeGreaterThan(0);
    // Buffs like Herald of Chayula don't count as damage skills.
    expect(prof.finalGroups.get("Ethereal Knives")).toEqual(new Set(["Rapid Attacks II", "Living Lightning II", "Ricochet II", "Fork"]));
  });

  it("levels with a final skill as soon as one is available", () => {
    const r = recommend(1, prof, db, sk);
    expect(r.mains[0].name).toBe("Ethereal Knives");
    expect(r.mains[0].reasons).toContain("in your final build");
    expect(r.mains.length).toBeGreaterThan(1);
    expect(r.supports).toHaveLength(2);
  });

  it("only recommends what you can get at that level", () => {
    for (const lv of [1, 10, 20, 33]) {
      const r = recommend(lv, prof, db, sk);
      for (const p of [...r.mains, ...r.supports, ...r.supportAlts]) expect(p.level).toBeLessThanOrEqual(lv);
    }
  });

  it("moves to the final supports once they unlock", () => {
    const r = recommend(45, prof, db, sk);
    expect(r.supports.map((s) => s.name)).toEqual(expect.arrayContaining(["Rapid Attacks II", "Ricochet II", "Fork"]));
  });

  it("never pairs a typed damage support with a skill that lacks that damage", () => {
    const r = recommend(20, prof, db, sk);
    expect(r.supports.map((s) => s.name)).not.toContain("Elemental Armament I");
    expect(r.supports.map((s) => s.name)).not.toContain("Elemental Armament II");
  });

  it("builds a leveling plan with a step at each change", () => {
    const plan = levelingPlan(prof, db, sk);
    expect(plan[0].fromLevel).toBe(1);
    expect(plan.map((s) => s.fromLevel)).toEqual([...plan.map((s) => s.fromLevel)].sort((a, b) => a - b));
    expect(plan.length).toBeGreaterThan(2);
  });
});

describe("support fit", () => {
  const p = toPlanner(teyo as PobBuild, gems as GemDb);
  const prof = profileOf(p, gems as GemDb);
  const at = (lv: number) => recommend(lv, prof, gems as GemDb, skills as SkillDb).supports.map((s) => s.name);
  it("uses the early tier of your final supports", () => {
    expect(at(1)).toContain("Rapid Attacks I");
    expect(at(45)).toContain("Rapid Attacks II");
  });
  it("never puts a cooldown on the skill you clear with", () => {
    for (const lv of [1, 20, 40, 60]) expect(at(lv)).not.toContain("Hourglass");
  });
  it("leaves out supports for damage the skill doesn't deal", () => {
    for (const lv of [10, 30, 50]) {
      expect(at(lv)).not.toContain("Swift Affliction I");
      expect(at(lv)).not.toContain("Brutality I");
    }
  });
});
