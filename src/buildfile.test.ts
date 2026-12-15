import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import treeJson from "../data/tree.json";
import { buildFileToPlanner, parseBuildFile } from "./buildfile";
import type { GemDb } from "./planner";
import type { TreeData } from "./tree";

const tree = treeJson as unknown as TreeData;

const sample = JSON.stringify({
  name: "Storm Monk",
  ascendancy: "Invoker",
  passives: [
    "attack_speed25",
    { id: "attack_speed27", level_interval: [1, 10] },
    "attack_damage1",
    "attack_damage3",
    { id: "shadow_monk_notable1", level_interval: 8 },
    "no_such_node",
  ],
  skills: [
    {
      id: "Metadata/Items/Gems/SkillGemFallingThunder",
      support_skills: [{ id: "Metadata/Items/Gem/SkillGemAddedLightningDamageSupport", level_interval: [1, 15] }],
    },
    { id: "Metadata/Items/Gems/SkillGemIceStrike", level_interval: 16 },
  ],
});

describe(".build files", () => {
  it("rejects what isn't a build", () => {
    expect(() => parseBuildFile("not json")).toThrow();
    expect(() => parseBuildFile("{}")).toThrow();
  });

  const p = buildFileToPlanner(parseBuildFile(sample), gems as GemDb, tree);

  it("gets the class from the ascendancy", () => {
    expect(p.class).toBe("Monk");
    expect(p.name).toBe("Storm Monk");
  });

  it("makes a stage at each level range", () => {
    expect(p.stages.map((s) => s.title)).toEqual(["Level 1–15", "Level 16+"]);
    expect(p.stages[0].groups[0].main.name).toBe("Falling Thunder");
    expect(p.stages[0].groups[0].supports.map((g) => g.name)).toEqual([expect.stringContaining("Lightning")]);
    expect(p.stages[1].groups.map((g) => g.main.name)).toEqual(["Falling Thunder", "Ice Strike"]);
    expect(p.stages[1].groups[0].supports).toHaveLength(0);
  });

  it("maps passives by their id and keeps planner levels", () => {
    expect(p.tree).toHaveLength(5);
    expect(p.tree.find((t) => t.id === 49220)).toMatchObject({ from: 8 });
    expect(p.tree.find((t) => t.id === 42857)).toMatchObject({ from: 1, to: 10 });
  });
});
