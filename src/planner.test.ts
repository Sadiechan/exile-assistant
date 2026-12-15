import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import teyo from "./fixtures/teyo_build.json";
import {
  gemIndex,
  levelFromTitle,
  stageDiff,
  stageFor,
  toPlanner,
  unlockOf,
  upcoming,
  type GemDb,
  type PobBuild,
} from "./planner";

const db = gems as GemDb;
const build = teyo as PobBuild;

describe("gem lookup", () => {
  const find = gemIndex(db);
  it("falls back to the skill id when the game id changed", () => {
    const g = find({ name: "Into the Breach", gem_id: "Metadata/Items/Gem/SkillGemAscendancyIntoTheBreach", skill_id: "IntoTheBreachPlayer" });
    expect(g?.name).toBe("Into the Breach");
  });
  it("falls back to the name", () => {
    expect(find({ name: "ice nova", gem_id: null, skill_id: null })?.type).toBe("Spell");
  });
  it("prefers the cuttable gem when a name repeats", () => {
    expect(find({ name: "Spark", gem_id: null, skill_id: null })?.tier).toBe(1);
  });
});

describe("unlockOf", () => {
  const find = gemIndex(db);
  const at = (name: string) => unlockOf(find({ name, gem_id: null, skill_id: null }));
  it("maps skill gem tier to uncut gem drop level", () => {
    expect(at("Ethereal Knives")).toEqual({ kind: "level", level: 1 });
    expect(at("Whirling Blades")).toEqual({ kind: "level", level: 23 });
    expect(at("Eclipse")).toEqual({ kind: "level", level: 53 });
  });
  it("maps support tier to item level", () => {
    expect(at("Magnified Area II")).toEqual({ kind: "level", level: 33 });
    expect(at("Execute III")).toEqual({ kind: "level", level: 55 });
  });
  it("marks ascendancy and lineage gems as special", () => {
    expect(at("Into the Breach").kind).toBe("special");
    expect(at("Morgana's Tempest").kind).toBe("special");
  });
  it("says unknown for gems missing from the data", () => {
    expect(unlockOf(undefined).kind).toBe("unknown");
  });
});

describe("levelFromTitle", () => {
  it.each([
    ["Lvl 30", 30],
    ["Level 12-24", 12],
    ["L45 swap", 45],
    ["Act 3", 33],
    ["Endgame", 65],
    ["Maps", 65],
    ["20 - clear speed", 20],
    ["Bossing setup", null],
  ])("%s", (title, want) => {
    expect(levelFromTitle(title)).toBe(want);
  });
});

describe("Teyo's Monk", () => {
  const p = toPlanner(build, db);

  it("keeps class and ascendancy", () => {
    expect(p.class).toBe("Monk");
    expect(p.ascendancy).toBe("Acolyte of Chayula");
  });

  it("has one stage starting at level 1 with the 13 socketed groups", () => {
    expect(p.stages).toHaveLength(1);
    expect(p.stages[0].title).toBe("Final build");
    expect(p.stages[0].fromLevel).toBe(1);
    // Weapon-granted attacks (Dagger Stab, Sword Slash...) are left out.
    expect(p.stages[0].groups).toHaveLength(13);
    expect(p.stages[0].groups[0].isMain).toBe(true);
    expect(p.stages[0].groups[0].main.name).toBe("Herald of Chayula");
  });

  it("lists what unlocks later, soonest first", () => {
    const next = upcoming(p.stages[0], 20);
    expect(next[0].level).toBe(23);
    expect(next.filter((n) => n.level === 23).map((n) => n.gem.name)).toEqual(["Temporal Chains", "Whirling Blades"]);
    expect(next.map((n) => n.level)).toEqual([...next.map((n) => n.level)].sort((a, b) => a - b));
    expect(next.some((n) => n.gem.name === "Ethereal Knives")).toBe(false);
  });
});

describe("stages", () => {
  const set = (title: string, ...names: string[]) => ({
    title,
    groups: [{ label: "", slot: null, enabled: true, gems: names.map((name) => ({ name, gem_id: null, skill_id: null, level: 1, quality: 0, enabled: true })) }],
  });
  const leveling: PobBuild = {
    ...build,
    main_group: 1,
    active_skill_set: 3,
    skill_sets: [set("Act 1", "Spark", "Arcane Tempo I"), set("Lvl 30", "Arc", "Lightning Penetration"), set("Endgame", "Arc", "Lightning Mastery")],
  };
  const p = toPlanner(leveling, db);

  it("orders stages by level from their titles", () => {
    expect(p.stages.map((s) => s.fromLevel)).toEqual([1, 30, 65]);
    expect(stageFor(p, 12)).toBe(0);
    expect(stageFor(p, 30)).toBe(1);
    expect(stageFor(p, 80)).toBe(2);
  });

  it("shows what to swap at the next stage", () => {
    expect(stageDiff(p.stages[1], p.stages[2])).toEqual({ add: ["Lightning Mastery"], drop: ["Lightning Penetration"] });
  });
});
