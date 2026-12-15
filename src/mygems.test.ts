import { describe, expect, it } from "vitest";
import gems from "../data/gems.json";
import { addGem, family, parseGem, pobSkills, pobSkillText, removeSkill, type MyGems } from "./mygems";
import { gemIndex, type GemDb } from "./planner";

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
