// Your gear, one item per slot, and the stats it adds up to with the passive
// tree and the campaign quests. Pure logic: no Tauri or DOM.

import type { Item, Slot } from "./items";
import { questSpiritAt, resistsAt, type Where } from "./stage";

export const GEAR_SLOTS = ["weapon", "offhand", "helmet", "body", "gloves", "boots", "belt", "amulet", "ring1", "ring2"] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

export const SLOT_LABEL: Record<GearSlot, string> = {
  weapon: "Weapon",
  offhand: "Off-hand",
  helmet: "Helmet",
  body: "Body Armour",
  gloves: "Gloves",
  boots: "Boots",
  belt: "Belt",
  amulet: "Amulet",
  ring1: "Ring",
  ring2: "Ring",
};

export type Gear = Partial<Record<GearSlot, Item>>;

/**
 * Where a copied item goes. Rings fill the empty ring slot first, then replace
 * the ring that is worth less to you. A two-handed weapon empties the off-hand.
 */
export function slotFor(item: Item, gear: Gear, worth: (i: Item) => number): GearSlot | null {
  const s: Slot | null = item.slot;
  if (!s) return null;
  if (s !== "ring") return s;
  if (!gear.ring1) return "ring1";
  if (!gear.ring2) return "ring2";
  return worth(gear.ring1) <= worth(gear.ring2) ? "ring1" : "ring2";
}

export const isTwoHanded = (i: Item) => i.keys.includes("two_hand_weapon");

export interface Stats {
  life: number;
  lifeIncreased: number;
  energyShield: number;
  /** From gear and tree only. */
  resistsGear: Record<Res, number>;
  /** Gear + tree + quests + the act's penalty: what the character sheet shows (before the 75% cap). */
  resists: Record<Res, number>;
  penalty: number;
  str: number;
  dex: number;
  int: number;
  movement: number;
  spirit: number;
  weaponDps: number | null;
}

export type Res = "fire" | "cold" | "lightning" | "chaos";
const RES: Res[] = ["fire", "cold", "lightning", "chaos"];
const ELEMENTAL: Res[] = ["fire", "cold", "lightning"];

function emptyStats(): Stats {
  return {
    life: 0,
    lifeIncreased: 0,
    energyShield: 0,
    resistsGear: { fire: 0, cold: 0, lightning: 0, chaos: 0 },
    resists: { fire: 0, cold: 0, lightning: 0, chaos: 0 },
    penalty: 0,
    str: 0,
    dex: 0,
    int: 0,
    movement: 0,
    spirit: 0,
    weaponDps: null,
  };
}

const ATTR: Record<string, "str" | "dex" | "int"> = { strength: "str", dexterity: "dex", intelligence: "int" };

/** Adds one stat line ("+12% to Fire Resistance") to the totals. Lines it doesn't know are skipped. */
export function addLine(st: Stats, line: string) {
  const l = line.replace(/(-?\d+(?:\.\d+)?)\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1").trim();
  let m: RegExpMatchArray | null;
  if ((m = l.match(/^\+?(-?\d+) to maximum Life$/i))) st.life += +m[1];
  else if ((m = l.match(/^(\d+)% increased maximum Life$/i))) st.lifeIncreased += +m[1];
  else if ((m = l.match(/^\+?(\d+) to maximum Energy Shield$/i))) st.energyShield += +m[1];
  else if ((m = l.match(/^\+?(-?\d+)% to all Elemental Resistances$/i))) for (const r of ELEMENTAL) st.resistsGear[r] += +m[1];
  else if ((m = l.match(/^\+?(-?\d+)% to (Fire|Cold|Lightning|Chaos) Resistance$/i))) st.resistsGear[m[2].toLowerCase() as Res] += +m[1];
  else if ((m = l.match(/^\+?(-?\d+)% to (Fire|Cold|Lightning|Chaos) and (Fire|Cold|Lightning|Chaos) Resistances$/i))) {
    st.resistsGear[m[2].toLowerCase() as Res] += +m[1];
    st.resistsGear[m[3].toLowerCase() as Res] += +m[1];
  } else if ((m = l.match(/^\+?(\d+) to all Attributes$/i))) {
    st.str += +m[1];
    st.dex += +m[1];
    st.int += +m[1];
  } else if ((m = l.match(/^\+?(\d+) to (Strength|Dexterity|Intelligence)$/i))) st[ATTR[m[2].toLowerCase()]] += +m[1];
  else if ((m = l.match(/^\+?(\d+) to (Strength|Dexterity|Intelligence) and (Strength|Dexterity|Intelligence)$/i))) {
    st[ATTR[m[2].toLowerCase()]] += +m[1];
    st[ATTR[m[3].toLowerCase()]] += +m[1];
  } else if ((m = l.match(/^(\d+)% increased Movement Speed$/i))) st.movement += +m[1];
  else if ((m = l.match(/^\+?(\d+) to Spirit$/i))) st.spirit += +m[1];
}

/** Stats from your gear, the passive points you have taken and the quests you've done. */
export function computeStats(gear: Gear, treeLines: string[], where: Where): Stats {
  const st = emptyStats();
  for (const slot of GEAR_SLOTS) {
    const item = gear[slot];
    if (!item) continue;
    for (const mod of item.mods) for (const part of mod.text.split(" / ")) addLine(st, part);
    if (slot === "weapon" && item.weapon) st.weaponDps = item.weapon.dps;
  }
  for (const l of treeLines) addLine(st, l);
  const q = resistsAt(where);
  st.penalty = q.penalty;
  for (const r of RES) {
    const quest = r === "chaos" ? 0 : q.fromQuests[r];
    // Chaos resistance has no act penalty.
    st.resists[r] = st.resistsGear[r] + quest + (r === "chaos" ? 0 : q.penalty);
  }
  st.spirit += questSpiritAt(where);
  return st;
}
