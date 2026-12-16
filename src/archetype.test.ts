import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import skills from "../data/skills.json";
import { archetypeOf, profileOf, recommend, type SkillDb } from "./engine";
import { toPlanner, type GemDb, type PobBuild } from "./planner";
import build from "./fixtures/teyo-lvl36.json";

const db = gems as GemDb;
const prof = profileOf(toPlanner(build as unknown as PobBuild, db), db);

describe("Decay archetype (Herald of Chayula)", () => {
  it("is found from the build's Herald of Chayula", () => {
    expect(archetypeOf(prof)?.id).toBe("chayula-decay");
  });

  it("puts the skills that add Hits first once guides switch to Decay", () => {
    const rec = recommend(36, prof, db, skills as SkillDb);
    expect(rec.mains[0].name).toBe("Whirling Blades");
    expect(rec.mains[0].reasons[0]).toMatch(/core \(Herald of Chayula\)/);
    expect(rec.supports.map((s) => s.name)).toContain("Chain II");
    expect(rec.boss).toBeUndefined(); // Blade Vortex comes at 42
    expect(recommend(42, prof, db, skills as SkillDb).boss?.name).toBe("Blade Vortex");
    expect(rec.core?.perHit).toBe(29);
    expect(rec.core?.supports).toEqual(expect.arrayContaining(["Deadly Herald", "Chaos Attunement"]));
    expect(rec.setup.map((x) => x.name)).toContain("Despair");
  });

  it("stays out of the way before the switch", () => {
    const rec = recommend(20, prof, db, skills as SkillDb);
    expect(rec.core).toBeUndefined();
  });
});
