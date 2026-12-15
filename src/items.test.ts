import { describe, expect, it } from "vitest";
import modsJson from "../data/mods.json";
import { ITEMS } from "./fixtures/items";
import { computeStats, slotFor, type Gear } from "./gear";
import { fillTemplate, idealStats, parseItem, scoreItem, statWeight, templateOf, type ModDb, type Wants } from "./items";

const mods = modsJson as unknown as ModDb;
const fx = (n: string) => ITEMS[n];

const knives: Wants = { kind: "attack", damage: new Set(["physical", "chaos"]), delivery: new Set(["projectile"]), attribute: "dex" };
const spark: Wants = { kind: "spell", damage: new Set(["lightning"]), delivery: new Set(["projectile"]), attribute: "int" };

describe("templates", () => {
  it("takes the numbers out, and the tier ranges Ctrl+Alt+C adds", () => {
    expect(templateOf("+25(20-29) to maximum Life")).toEqual({ template: "+# to maximum Life", values: [25] });
    expect(templateOf("Adds 7 to 13 Physical Damage")).toEqual({ template: "Adds # to # Physical Damage", values: [7, 13] });
  });
  it("fills a template with ranges", () => {
    expect(fillTemplate("Adds # to # Physical Damage", [[6, 9], [11, 16]])).toBe("Adds (6-9) to (11-16) Physical Damage");
  });
});

describe("parsing", () => {
  it("reads a weapon: slot, DPS and mod tiers", () => {
    const d = parseItem(fx("dagger.txt"), mods)!;
    expect(d.slot).toBe("weapon");
    expect(d.itemLevel).toBe(25);
    expect(d.reqLevel).toBe(22);
    expect(d.weapon?.dps).toBe(40.5);
    const added = d.mods.find((m) => m.template === "Adds # to # Physical Damage")!;
    expect(added.def).toBeDefined();
    expect(added.tier).toBeGreaterThan(1);
    expect(added.quality).toBeGreaterThan(0.5);
  });
  it("reads the advanced copy: implicits, hybrids and tiers", () => {
    const r = parseItem(fx("ring-advanced.txt"), mods)!;
    expect(r.slot).toBe("ring");
    expect(r.mods.find((m) => m.kind === "implicit")?.text).toBe("+22% to Cold Resistance");
    const hybrid = r.mods.find((m) => m.template.includes("\n"));
    expect(hybrid?.text).toBe("10% increased Mana Regeneration Rate / 5% increased Light Radius");
    expect(r.mods.find((m) => m.template === "+# to maximum Life")?.def).toBeDefined();
  });
  it("knows runes and armour types", () => {
    const b = parseItem(fx("boots.txt"), mods)!;
    expect(b.slot).toBe("boots");
    expect(b.keys).toContain("dex_armour");
    expect(b.mods.find((m) => m.kind === "rune")?.text).toBe("+10% to Lightning Resistance");
  });
  it("leaves out what isn't gear", () => {
    expect(parseItem(fx("flask.txt"), mods)?.slot).toBeNull();
    expect(parseItem("hello", mods)).toBeNull();
  });
});

describe("what a build wants", () => {
  it("weighs damage only for the build's damage and skill kind", () => {
    expect(statWeight("#% increased Physical Damage", ["damage", "physical", "attack"], knives)).toBeGreaterThan(2);
    expect(statWeight("#% increased Spell Damage", ["caster", "damage"], knives)).toBe(0);
    expect(statWeight("Adds # to # Fire Damage", ["damage", "fire", "attack"], knives)).toBe(0);
    expect(statWeight("+# to Level of all Lightning Spell Skills", ["caster", "gem", "lightning"], spark)).toBe(5);
    expect(statWeight("+# to maximum Life", ["life"], spark)).toBe(3);
  });
  it("lists the stats to look for on a dagger", () => {
    const ideal = idealStats(["dagger", "one_hand_weapon", "weapon"], 30, knives, mods, 5).map((s) => s.template);
    expect(ideal).toContain("Adds # to # Physical Damage");
    expect(ideal).toContain("#% increased Physical Damage");
    expect(ideal).not.toContain("#% increased Spell Damage");
  });
  it("scores an item higher for the build it fits", () => {
    const d = parseItem(fx("dagger.txt"), mods)!;
    expect(scoreItem(d, knives, mods).score).toBeGreaterThan(scoreItem(d, spark, mods).score);
    // Four good mods out of six possible.
    expect(scoreItem(d, knives, mods).score).toBeGreaterThan(35);
  });
});

describe("gear", () => {
  it("fills empty ring slots first, then replaces the worse ring", () => {
    const r = parseItem(fx("ring-advanced.txt"), mods)!;
    expect(slotFor(r, {}, () => 0)).toBe("ring1");
    expect(slotFor(r, { ring1: r }, () => 0)).toBe("ring2");
    const worth = (i: typeof r) => (i === r ? 10 : 5);
    const other = { ...r };
    expect(slotFor(r, { ring1: r, ring2: other }, worth)).toBe("ring2");
  });
  it("adds up resists with quests and the act penalty", () => {
    const g: Gear = { ring1: parseItem(fx("ring-advanced.txt"), mods)!, boots: parseItem(fx("boots.txt"), mods)! };
    const st = computeStats(g, ["+5% to Fire Resistance", "+10 to maximum Life"], { act: 4, areaLevel: 45 });
    // Fire: 18 ring + 5 tree + 10 quest - 30 penalty.
    expect(st.resists.fire).toBe(3);
    // Cold: 22 implicit + 13 boots + 10 quest - 30.
    expect(st.resists.cold).toBe(15);
    // Lightning: 10 rune + 10 quest - 30.
    expect(st.resists.lightning).toBe(-10);
    expect(st.life).toBe(35);
    expect(st.int).toBe(10);
    expect(st.movement).toBe(15);
  });
});
