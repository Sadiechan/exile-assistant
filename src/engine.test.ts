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

  it("levels with what guides and PoB rate, not a final skill that hits softly", () => {
    const r = recommend(1, prof, db, sk);
    expect(r.mains[0].name).not.toBe("Ethereal Knives");
    expect(r.mains.length).toBeGreaterThan(1);
    expect(r.supports.length).toBeLessThanOrEqual(2);
    // Monk guides level with a Quarterstaff; the build's final skills use daggers.
    expect(prof.levelingWeapon).toBe("Quarterstaff");
    expect(r.final?.name).toBe("Whirling Blades");
    expect(r.final?.ready).toBe(false);
  });

  it("explains each pick", () => {
    const r = recommend(20, prof, db, sk);
    for (const p of r.mains) expect(p.reasons.length).toBeGreaterThan(0);
    expect(r.mains[0].reasons.join(" ")).toMatch(/guides|PoB|damage per hit/);
  });

  it("keeps a final skill that hits softly with leveling gear behind, and says why", () => {
    // Without its Decay core (Herald of Chayula), the build's final skill is judged on PoB's numbers alone.
    const plain = { ...prof, finalActives: new Set([...prof.finalActives].filter((n) => n !== "Herald of Chayula")) };
    const r = recommend(65, plain, db, sk);
    expect(r.final?.ready).toBe(false);
    expect(r.final?.why).toMatch(/hits \d+% as hard as/);
  });

  it("with its Decay core, the final skill that adds Hits is ready", () => {
    const r = recommend(65, prof, db, sk);
    expect(r.core?.skill).toBe("Herald of Chayula");
    expect(r.mains[0].reasons[0]).toMatch(/core/);
  });

  it("listens to your own feel ratings", () => {
    const before = recommend(20, prof, db, sk).mains[0].name;
    const after = recommend(20, prof, db, sk, { [before]: -1 }).mains[0].name;
    expect(after).not.toBe(before);
  });

  it("pairs the main skill with what sets it up", () => {
    const r = recommend(20, prof, db, sk);
    if (r.mains[0].name === "Falling Thunder") expect(r.setup.map((x) => x.name)).toContain("Killing Palm");
    expect(r.spirit.map((x) => x.name)).toContain("Herald of Ice");
  });

  it("only recommends what you can get at that level", () => {
    for (const lv of [1, 10, 20, 33]) {
      const r = recommend(lv, prof, db, sk);
      for (const p of [...r.mains, ...r.supports, ...r.supportAlts]) expect(p.level).toBeLessThanOrEqual(lv);
    }
  });

  it("never pairs a typed damage support with a skill that lacks that damage", () => {
    for (const lv of [1, 20, 45]) {
      const r = recommend(lv, prof, db, sk);
      const tags = Object.values(db).find((g) => g.name === r.mains[0].name && !g.support)!.tags;
      if (["fire", "cold", "lightning"].some((t) => tags.includes(t))) continue;
      expect(r.supports.map((s) => s.name)).not.toContain("Elemental Armament I");
      expect(r.supports.map((s) => s.name)).not.toContain("Elemental Armament II");
    }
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
