import { describe, expect, it } from "vitest";
import { deltaParts, planSkillText, statsSummary, type PobStats } from "./pob";

const base: PobStats = {
  dps: 1000, hit: 100, speed: 1.5, life: 500, es: 0, mana: 100, spirit: 30, armour: 0, evasion: 200,
  fire: 20, cold: 10, lightning: 0, chaos: 0, ehp: 2000, str: 20, dex: 30, int: 10,
};

describe("PoB numbers", () => {
  it("lists what changes", () => {
    const parts = deltaParts({ before: base, after: { ...base, dps: 1620, life: 531, fire: 0 } });
    expect(parts).toEqual([
      { text: "+620 DPS (+62%)", good: true },
      { text: "+31 life", good: true },
      { text: "-20% fire res", good: false },
    ]);
    expect(deltaParts({ before: base, after: base })).toEqual([]);
  });

  it("uses the plan's skill until you copy your gems", () => {
    expect(planSkillText("Ice Strike", ["Magnified Area I"], 6)).toEqual(["Ice Strike 6/0  1\nMagnified Area I 1/0  1"]);
    expect(planSkillText(null, [], 6)).toEqual([]);
  });

  it("summarises", () => {
    expect(statsSummary(base)).toBe("1,000 DPS · Life 500 · Res 20/10/0/0 · EHP 2,000");
  });
});
