import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import { addGem, family, gemsFromPob, parseGem, pobSkills, pobSkillText, removeSkill, type MyGems } from "./mygems";
import { gemIndex, type GemDb, type GemInfo } from "./planner";

const idx = gemIndex(gems as GemDb);
const find = (name: string) => idx({ name, gem_id: null, skill_id: null });

const ICE = `Item Class: Skill Gems
Rarity: Gem
Ice Strike
--------
Attack, AoE, Melee, Strike, Cold
Level: 6
Quality: +12% (augmented)
--------
Requires: Level 14`;

const MAG = `Item Class: Support Gems
Rarity: Gem
Magnified Area II
--------
Support, AoE
--------
Supports any skill gem.`;

describe("gem copies", () => {
  it("reads skills and supports", () => {
    expect(parseGem(ICE, find)).toEqual({ name: "Ice Strike", support: false, level: 6, quality: 12 });
    expect(parseGem(MAG, find)).toEqual({ name: "Magnified Area II", support: true, level: 1, quality: 0 });
    expect(parseGem("Rarity: Gem\nIce Strike\n--------\nLevel: 3 (Max)", find)?.level).toBe(3);
    expect(parseGem("Item Class: Rings\nRarity: Rare\nX", find)).toBeNull();
  });

  it("groups supports under the skill copied last", () => {
    let s: MyGems = { skills: [], current: 0 };
    s = addGem(s, parseGem(MAG, find)!); // no skill yet: ignored
    expect(s.skills).toHaveLength(0);
    s = addGem(s, parseGem(ICE, find)!);
    s = addGem(s, parseGem(MAG, find)!);
    s = addGem(s, { name: "Magnified Area I", support: true, level: 1, quality: 0 });
    expect(s.skills[0].supports.map((x) => x.name)).toEqual(["Magnified Area I"]);
    s = addGem(s, { name: "Tempest Bell", support: false, level: 4, quality: 0 });
    expect(s.current).toBe(1);
    s = addGem(s, { name: "Ice Strike", support: false, level: 7, quality: 0 });
    expect(s.current).toBe(0);
    expect(s.skills[0].main.level).toBe(7);
    expect(pobSkills(s)[0]).toBe("Ice Strike 7/0  1\nMagnified Area I 1/0  1");
    expect(pobSkills(s)).toHaveLength(2);
    s = removeSkill(s, 0);
    expect(s).toEqual({ skills: [{ main: { name: "Tempest Bell", level: 4, quality: 0 }, supports: [] }], current: 0 });
  });

  it("writes PoB socket groups", () => {
    expect(pobSkillText({ main: { name: "Spark", level: 5, quality: 0 }, supports: [] })).toBe("Spark 5/0  1");
    expect(family("Magnified Area II")).toBe(family("Magnified Area I"));
  });
});

describe("gemsFromPob", () => {
  const db: Record<string, GemInfo> = {
    "Viper Strike": { name: "Viper Strike", type: "Active", support: false, tier: 1, tags: [], attribute: "dex" },
    "Deadly Poison II": { name: "Deadly Poison II", type: "Support", support: true, tier: 1, tags: [], attribute: "dex" },
    Shroud: { name: "Shroud", type: "Active", support: false, tier: 1, tags: [], attribute: "dex" },
  };
  const g = (name: string, enabled = true) => ({ name, gem_id: null, skill_id: null, level: 10, quality: 5, enabled });
  it("makes one skill per enabled group, main group current", () => {
    const out = gemsFromPob(
      [
        { enabled: true, gems: [g("Shroud")] },
        { enabled: false, gems: [g("Viper Strike")] },
        { enabled: true, gems: [g("Viper Strike"), g("Deadly Poison II"), g("Shroud", false)] },
        { enabled: true, gems: [g("Deadly Poison II")] },
        { enabled: true, slot: "Weapon 1", gems: [g("Viper Strike")] },
      ],
      3,
      (x) => db[x.name],
    );
    expect(out.skills.map((s) => s.main.name)).toEqual(["Shroud", "Viper Strike"]);
    expect(out.skills[1].supports).toEqual([{ name: "Deadly Poison II", level: 10, quality: 5 }]);
    expect(out.current).toBe(1);
  });
});
