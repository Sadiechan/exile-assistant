// Items copied in the game with Ctrl+C (or Ctrl+Alt+C): parse the text, find
// each mod's tier from PoB's mod data, and weigh every stat for the build.
// Pure logic: no Tauri or DOM.

import type { Profile } from "./engine";

/** One tier of a mod in data/mods.json. */
export interface ModTier {
  lv: number;
  v: [number, number][];
  /** Item types it rolls on (PoB weight keys). */
  s: string[];
}

export interface ModDef {
  type: "p" | "s";
  tags: string[];
  tiers: ModTier[];
}

export type ModDb = Record<string, ModDef>;

export type Slot = "weapon" | "offhand" | "helmet" | "body" | "gloves" | "boots" | "belt" | "amulet" | "ring";

export type ModKind = "explicit" | "implicit" | "rune" | "enchant";

export interface ItemMod {
  text: string;
  kind: ModKind;
  /** The text with numbers taken out, as in data/mods.json. */
  template: string;
  values: number[];
  /** Explicit mods found in the mod data. */
  def?: ModDef;
  /** 1 is the best tier that exists for this item type. */
  tier?: number;
  /** Roll compared with the best tier this item level can have, 0 to 1. */
  quality?: number;
}

export interface WeaponStats {
  phys: number;
  ele: number;
  chaos: number;
  aps: number;
  crit: number;
  /** Damage per second: physical, elemental and chaos added together. */
  dps: number;
}

export interface Item {
  raw: string;
  itemClass: string;
  rarity: string;
  name: string;
  base: string;
  itemLevel: number;
  reqLevel: number;
  slot: Slot | null;
  /** PoB weight keys of this item, to find which mods can roll on it. */
  keys: string[];
  mods: ItemMod[];
  weapon?: WeaponStats;
}

const ONE_HAND: Record<string, string> = {
  Daggers: "dagger",
  Claws: "claw",
  "One Hand Swords": "sword",
  "One Hand Maces": "mace",
  "One Hand Axes": "axe",
  Spears: "spear",
  Flails: "flail",
  Sceptres: "sceptre",
  Wands: "wand",
};
const TWO_HAND: Record<string, string> = {
  "Two Hand Swords": "sword",
  "Two Hand Maces": "mace",
  "Two Hand Axes": "axe",
  Quarterstaves: "warstaff",
  Bows: "bow",
  Crossbows: "crossbow",
  Staves: "staff",
  Talismans: "talisman",
  Traps: "trap",
};
const OFFHAND: Record<string, string> = { Shields: "shield", Bucklers: "shield", Foci: "focus", Quivers: "quiver" };
const ARMOUR: Record<string, Slot> = { "Body Armours": "body", Helmets: "helmet", Gloves: "gloves", Boots: "boots" };
const ARMOUR_KEY: Record<string, string> = { body: "body_armour", helmet: "helmet", gloves: "gloves", boots: "boots" };
const JEWELLERY: Record<string, Slot> = { Belts: "belt", Amulets: "amulet", Rings: "ring" };

/** Item type -> overlay slot and PoB weight keys. */
export function slotOf(itemClass: string, props: Record<string, string>): { slot: Slot | null; keys: string[] } {
  if (ONE_HAND[itemClass]) return { slot: "weapon", keys: [ONE_HAND[itemClass], "one_hand_weapon", "weapon"] };
  if (TWO_HAND[itemClass]) return { slot: "weapon", keys: [TWO_HAND[itemClass], "two_hand_weapon", "weapon"] };
  if (OFFHAND[itemClass]) {
    const keys = [OFFHAND[itemClass]];
    if (keys[0] === "shield") keys.push(...attrKeys(props, "shield"));
    return { slot: "offhand", keys };
  }
  if (ARMOUR[itemClass]) {
    const slot = ARMOUR[itemClass];
    return { slot, keys: [ARMOUR_KEY[slot], "armour", ...attrKeys(props, "armour")] };
  }
  if (JEWELLERY[itemClass]) return { slot: JEWELLERY[itemClass], keys: [JEWELLERY[itemClass]] };
  return { slot: null, keys: [] };
}

/** Armour, Evasion and Energy Shield say which attribute an armour piece belongs to. */
function attrKeys(props: Record<string, string>, kind: "armour" | "shield"): string[] {
  const a = ["str", "dex", "int"].filter((_, i) => [props["Armour"], props["Evasion Rating"], props["Energy Shield"]][i] != null);
  return a.length ? [`${a.join("_")}_${kind}`] : [];
}

const NUM = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|(-?\d+(?:\.\d+)?)/g;
const SUFFIX = /\s*\((implicit|rune|enchant|crafted|desecrated|fractured|augmented|unscalable value)\)\s*$/i;

/** "+15(10-19) to maximum Life" -> template "+# to maximum Life" and values [15]. */
export function templateOf(line: string): { template: string; values: number[] } {
  // Ctrl+Alt+C shows the tier range after each value: keep the value only.
  const plain = line.replace(/(-?\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, "$1");
  const values: number[] = [];
  const template = plain.replace(NUM, (_m, a, _b, n) => {
    values.push(Number(n ?? a));
    return "#";
  });
  return { template, values };
}

/** Item level -> which tiers can roll. Tier 1 is the best tier of all. */
function tiersFor(def: ModDef, keys: string[]): ModTier[] {
  return def.tiers.filter((t) => t.s.some((s) => keys.includes(s)));
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const magnitude = (t: ModTier, pick: 0 | 1) => sum(t.v.map((r) => Math.abs(r[pick])));

function rate(mod: ItemMod, keys: string[], itemLevel: number) {
  const def = mod.def!;
  const tiers = tiersFor(def, keys);
  if (!tiers.length) return;
  const m = sum(mod.values.map(Math.abs));
  // Best tier first, like the game's "Tier: 1".
  const ranked = [...tiers].sort((a, b) => magnitude(b, 1) - magnitude(a, 1));
  const idx = ranked.findIndex((t) => m >= magnitude(t, 0) - 1e-9);
  mod.tier = (idx < 0 ? ranked.length - 1 : idx) + 1;
  const reachable = ranked.filter((t) => t.lv <= Math.max(itemLevel, 1));
  const best = reachable[0] ?? ranked[ranked.length - 1];
  const top = magnitude(best, 1);
  mod.quality = top > 0 ? Math.min(1, m / top) : 1;
}

function parseRange(s: string): number {
  // "27-36 (fire), 9-13 (cold)" -> average of each range, added up.
  let total = 0;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)/g)) total += (Number(m[1]) + Number(m[2])) / 2;
  return total;
}

function weaponStats(props: Record<string, string>): WeaponStats | undefined {
  const aps = parseFloat(props["Attacks per Second"] ?? "");
  if (!aps) return undefined;
  const phys = parseRange(props["Physical Damage"] ?? "");
  const ele = ["Elemental Damage", "Fire Damage", "Cold Damage", "Lightning Damage"].reduce((s, k) => s + parseRange(props[k] ?? ""), 0);
  const chaos = parseRange(props["Chaos Damage"] ?? "");
  const crit = parseFloat(props["Critical Hit Chance"] ?? "") || 0;
  const r = (x: number) => Math.round(x * 10) / 10;
  return { phys: r(phys * aps), ele: r(ele * aps), chaos: r(chaos * aps), aps, crit, dps: r((phys + ele + chaos) * aps) };
}

/** Text the game copies for an item -> Item, or null if it isn't one we can use. */
export function parseItem(text: string, mods: ModDb): Item | null {
  const raw = text.replace(/\r\n/g, "\n").trim();
  if (!raw.startsWith("Item Class:")) return null;
  const sections = raw.split(/\n-{8}\n/).map((s) => s.split("\n").map((l) => l.trim()).filter(Boolean));
  const head = sections[0];
  const itemClass = head[0].replace("Item Class:", "").trim();
  const rarity = (head.find((l) => l.startsWith("Rarity:")) ?? "").replace("Rarity:", "").trim();
  const names = head.filter((l) => !l.startsWith("Item Class:") && !l.startsWith("Rarity:"));
  const name = names[0] ?? itemClass;
  const base = names[names.length - 1] ?? name;

  const props: Record<string, string> = {};
  let itemLevel = 0;
  let reqLevel = 0;
  const modLines: { text: string; kind: ModKind; header?: string }[] = [];
  for (const sec of sections.slice(1)) {
    const first = sec[0] ?? "";
    if (first.startsWith("Item Level:")) {
      itemLevel = parseInt(first.replace("Item Level:", ""), 10) || 0;
      continue;
    }
    if (first.startsWith("Requires") || first.startsWith("Requirements")) {
      const lv = sec.join(" ").match(/Level:?\s*(\d+)/);
      reqLevel = lv ? Number(lv[1]) : 0;
      continue;
    }
    if (/^(Sockets|Note|Grants Skill|Corrupted|Unidentified|Mirrored|Place into|Right click)/.test(first)) continue;
    // Properties: "Physical Damage: 35-72", "Armour: 3075 (augmented)".
    if (sec.every((l) => /^[A-Z][\w' ]+: /.test(l) && !l.startsWith("{"))) {
      for (const l of sec) {
        const i = l.indexOf(": ");
        props[l.slice(0, i)] = l.slice(i + 2).replace(/\s*\((augmented|unmet)\)/g, "");
      }
      continue;
    }
    let header: string | undefined;
    for (const l of sec) {
      if (l.startsWith("{")) {
        header = l;
        continue;
      }
      const kind: ModKind = /\(implicit\)$/i.test(l) || header?.includes("Implicit")
        ? "implicit"
        : /\(rune\)$/i.test(l)
          ? "rune"
          : /\(enchant\)$/i.test(l)
            ? "enchant"
            : "explicit";
      // Ctrl+Alt+C writes "+22(20-30)%": show the value only.
      const text = l.replace(SUFFIX, "").replace(/(-?\d+(?:\.\d+)?)\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1");
      modLines.push({ text, kind, header });
    }
  }

  const { slot, keys } = slotOf(itemClass, props);
  const out: ItemMod[] = [];
  for (let i = 0; i < modLines.length; i++) {
    const cur = modLines[i];
    const a = templateOf(cur.text);
    // Hybrid mods are two lines with one tier (e.g. "+# to Armour" and "#% increased Armour").
    const next = modLines[i + 1];
    if (cur.kind === "explicit" && next?.kind === "explicit" && (!next.header || next.header === cur.header)) {
      const b = templateOf(next.text);
      const def = mods[`${a.template}\n${b.template}`];
      if (def) {
        out.push({ text: `${cur.text} / ${next.text}`, kind: cur.kind, template: `${a.template}\n${b.template}`, values: [...a.values, ...b.values], def });
        i++;
        continue;
      }
    }
    out.push({ text: cur.text, kind: cur.kind, template: a.template, values: a.values, def: cur.kind === "explicit" ? mods[a.template] : undefined });
  }
  for (const m of out) if (m.def) rate(m, keys, itemLevel);
  return { raw, itemClass, rarity, name, base, itemLevel, reqLevel, slot, keys, mods: out, weapon: slot === "weapon" ? weaponStats(props) : undefined };
}

// ---- What a build wants -------------------------------------------------

/** What the stat weights look at: the main skill's damage, how it's used, and the build's attribute. */
export interface Wants {
  kind: "attack" | "spell" | "minion";
  damage: Set<string>;
  delivery: Set<string>;
  attribute: string | null;
  /** Resistances you are short of: they count more until you reach the cap. */
  needs?: Set<string>;
}

export function wantsOf(p: Profile, skillTags?: string[]): Wants {
  const elems = ["physical", "fire", "cold", "lightning", "chaos"];
  const own = skillTags?.filter((t) => elems.includes(t)) ?? [];
  return {
    kind: p.kind,
    damage: new Set(own.length ? own : [...p.damage.keys()]),
    delivery: new Set([...(skillTags ?? []), ...p.delivery.keys()]),
    attribute: p.attribute,
  };
}

const ELEMS = ["physical", "fire", "cold", "lightning", "chaos"];
const ATTR_WORD: Record<string, string> = { str: "strength", dex: "dexterity", int: "intelligence" };
const DEFENCE_OF: Record<string, string> = { str: "armour", dex: "evasion", int: "energy_shield" };

/**
 * How much a stat helps this build, from 0 (nothing) to about 5.
 * Damage counts only for damage types and skill kinds the build uses;
 * life, resistances, movement speed and your attribute always count.
 */
export function statWeight(template: string, tags: string[], w: Wants): number {
  const t = template.toLowerCase();
  const has = (x: string) => tags.includes(x);
  const elems = ELEMS.filter((e) => has(e) || t.includes(`${e} damage`));

  if (t.includes("movement speed")) return 4;
  if (t.includes("to level of all")) {
    const fits =
      (t.includes("spell") && w.kind === "spell") ||
      (t.includes("minion") && w.kind === "minion") ||
      (t.includes("melee") && w.delivery.has("melee")) ||
      (t.includes("projectile") && w.delivery.has("projectile")) ||
      (t.includes("attack") && w.kind === "attack");
    const elemOk = !elems.length || elems.some((e) => w.damage.has(e));
    return fits && elemOk ? 5 : 0;
  }
  if (has("minion") || t.startsWith("minions") || t.includes("allies")) return w.kind === "minion" ? 3 : 0;
  if (has("resistance") || t.includes("resistance")) {
    if (w.needs && [...w.needs].some((e) => t.includes(e) || t.includes("all elemental"))) return 4;
    return t.includes("chaos") ? 1.5 : 2.5;
  }
  if (t.includes("leech")) return w.kind === "attack" && t.includes("life") ? 1.5 : 0.5;
  if (t.includes("maximum life") || has("life") && t.includes("life") && !t.includes("leech") && !t.includes("regeneration") && !t.includes("per enemy")) {
    return t.includes("maximum life") ? 3 : 1;
  }
  if (t.includes("spirit")) return 1.5;
  if (has("attribute") || /\bto (strength|dexterity|intelligence|all attributes)/.test(t)) {
    const mine = w.attribute ? ATTR_WORD[w.attribute] : null;
    return t.includes("all attributes") || (mine && t.includes(mine)) ? 2 : 1;
  }
  if (has("damage") || has("caster_damage") || t.includes("damage")) {
    if (has("caster") || t.includes("spell")) {
      if (w.kind !== "spell") return 0;
    } else if (has("attack") || t.includes("attack")) {
      if (w.kind !== "attack") return 0;
    }
    if (elems.length && !elems.some((e) => w.damage.has(e))) return 0;
    return elems.length ? 4 : 3;
  }
  if (has("speed")) {
    if (t.includes("attack speed")) return w.kind === "attack" ? 3 : 0;
    if (t.includes("cast speed")) return w.kind === "spell" ? 3 : 0;
    return 1;
  }
  if (has("critical") || t.includes("critical")) return 2;
  if (t.includes("accuracy")) return w.kind === "attack" ? 1.5 : 0;
  if (has("defences")) {
    const mine = w.attribute ? DEFENCE_OF[w.attribute] : null;
    return mine && has(mine) ? 1.5 : 0.8;
  }
  if (has("mana")) return w.kind === "spell" ? 1 : 0.5;
  return 0.3;
}

export interface IdealStat {
  template: string;
  type: "p" | "s";
  weight: number;
  /** Best range you can find at this item level, for each number in the text. */
  best: [number, number][];
}

/** Stats to look for on an item type at an item level, most useful first. */
export function idealStats(keys: string[], itemLevel: number, w: Wants, mods: ModDb, limit = 8): IdealStat[] {
  const out: IdealStat[] = [];
  for (const [template, def] of Object.entries(mods)) {
    const tiers = tiersFor(def, keys).filter((t) => t.lv <= itemLevel);
    if (!tiers.length) continue;
    const weight = statWeight(template, def.tags, w);
    if (weight < 1) continue;
    const best = tiers.reduce((a, b) => (magnitude(b, 1) > magnitude(a, 1) ? b : a));
    out.push({ template, type: def.type, weight, best: best.v });
  }
  return out.sort((a, b) => b.weight - a.weight || a.template.localeCompare(b.template)).slice(0, limit);
}

/** "+# to maximum Life" with [[40, 59]] -> "+(40-59) to maximum Life". */
export function fillTemplate(template: string, ranges: [number, number][]): string {
  let i = 0;
  return template.replace(/#/g, () => {
    const r = ranges[i++];
    if (!r) return "#";
    return r[0] === r[1] ? String(r[0]) : `(${r[0]}-${r[1]})`;
  });
}

export interface ItemScore {
  /** 0 to 100: the item's stats against the best three prefixes and suffixes for you at its item level. */
  score: number;
  /** Explicit mods with their weight for you. */
  rated: { mod: ItemMod; weight: number }[];
}

export function scoreItem(item: Item, w: Wants, mods: ModDb): ItemScore {
  const rated = item.mods.map((mod) => ({ mod, weight: mod.def ? statWeight(mod.template, mod.def.tags, w) : statWeight(mod.template, [], w) }));
  const got = sum(rated.filter((r) => r.mod.kind === "explicit").map((r) => r.weight * (r.mod.quality ?? 0.5)));
  const ideal = idealStats(item.keys, Math.max(item.itemLevel, 1), w, mods, 999);
  const top = (type: "p" | "s") => ideal.filter((s) => s.type === type).slice(0, 3).reduce((s, x) => s + x.weight, 0);
  const max = top("p") + top("s");
  return { score: max > 0 ? Math.min(100, Math.round((100 * got) / max)) : 0, rated };
}
