// Path of Building's item text -> the text the game writes on Ctrl+C, so an
// item imported from PoB goes through the same parser as a copied one.
// Pure logic: no Tauri or DOM.

import type { GearSlot } from "./gear";

/** Base type name -> the game's item class ("Engraved Knife" -> "Daggers"), from data/bases.json. */
export type BaseClasses = Record<string, string>;

/** PoB slot names -> the overlay's gear slots. Flasks and charms are left out. */
export const POB_SLOT: Record<string, GearSlot> = {
  "Weapon 1": "weapon",
  "Weapon 2": "offhand",
  Helmet: "helmet",
  "Body Armour": "body",
  Gloves: "gloves",
  Boots: "boots",
  Belt: "belt",
  Amulet: "amulet",
  "Ring 1": "ring1",
  "Ring 2": "ring2",
};

const RARITY: Record<string, string> = { NORMAL: "Normal", MAGIC: "Magic", RARE: "Rare", UNIQUE: "Unique", RELIC: "Unique" };
/** PoB writes defences under its own names. */
const PROP: Record<string, string> = { Evasion: "Evasion Rating", Armour: "Armour", "Energy Shield": "Energy Shield", Ward: "Ward" };
const SKIP = /^(Unique ID|Item Level|Quality|Sockets|Rune|LevelReq|Implicits|Charm Slots|Radius|Limited to|Catalyst|Corrupted|Selected Variant|Variant|Has Alt Variant|League|Source|Prefix|Suffix|Crafted|Talisman Tier|Requires)\b/;

/** "{enchant}{rune}16% increased Physical Damage" -> the line as the game shows it. */
function modLine(line: string, implicit: boolean): string | null {
  const tags = [...line.matchAll(/\{([^}:]+)(?::[^}]*)?\}/g)].map((m) => m[1].toLowerCase());
  const text = line.replace(/\{[^}]*\}/g, "").trim();
  if (!text) return null;
  if (tags.includes("rune")) return `${text} (rune)`;
  if (tags.includes("enchant")) return `${text} (enchant)`;
  if (implicit) return `${text} (implicit)`;
  return text;
}

/** The base inside a magic item's name ("Heavy Engraved Knife of the Ox"): the longest one that fits. */
function baseIn(name: string, bases: BaseClasses): string | null {
  let best: string | null = null;
  for (const b of Object.keys(bases)) if (name.includes(b) && (!best || b.length > best.length)) best = b;
  return best;
}

/** Returns null when the text isn't a PoB item or its base is unknown. */
export function pobItemToGame(raw: string, bases: BaseClasses): string | null {
  const lines = raw.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const rarity = lines[0]?.match(/^Rarity:\s*(\w+)/)?.[1]?.toUpperCase();
  if (!rarity || !RARITY[rarity]) return null;
  let i = 1;
  const names: string[] = [];
  // Rare and unique items have a name line, then the base; normal and magic ones only one line.
  const nameLines = rarity === "RARE" || rarity === "UNIQUE" || rarity === "RELIC" ? 2 : 1;
  while (names.length < nameLines && i < lines.length && !/^[A-Z][\w ]*: /.test(lines[i])) names.push(lines[i++]);
  if (!names.length) return null;
  const base = names.length === 2 ? names[1] : bases[names[0]] ? names[0] : baseIn(names[0], bases);
  const cls = base ? bases[base] : undefined;
  if (!base || !cls) return null;

  const props: string[] = [];
  let itemLevel = 0;
  let req = 0;
  let quality = 0;
  let implicitCount = 0;
  for (; i < lines.length; i++) {
    const l = lines[i];
    const implicits = l.match(/^Implicits:\s*(\d+)/);
    if (implicits) {
      implicitCount = Number(implicits[1]);
      i++;
      break;
    }
    const kv = l.match(/^([A-Za-z][\w ]*):\s*(.*)$/);
    if (!kv) break; // no "Implicits:" line: the mods start here
    const [, k, v] = kv;
    if (k === "Item Level") itemLevel = Number(v) || 0;
    else if (k === "LevelReq") req = Number(v) || 0;
    else if (k === "Quality") quality = Number(v) || 0;
    else if (PROP[k]) props.push(`${PROP[k]}: ${v}`);
    else if (!SKIP.test(k)) break;
  }
  const mods = lines.slice(i);
  const implicit = mods.slice(0, implicitCount).map((l) => modLine(l, true));
  const explicit = mods.slice(implicitCount).map((l) => modLine(l, false));
  const runes = [...implicit, ...explicit].filter((l): l is string => !!l && /\((rune|enchant)\)$/.test(l));
  const impl = implicit.filter((l): l is string => !!l && !runes.includes(l));
  const expl = explicit.filter((l): l is string => !!l && !runes.includes(l));

  const head = [`Item Class: ${cls}`, `Rarity: ${RARITY[rarity]}`, ...(names.length === 2 ? names : [names[0]])];
  const sections: string[][] = [head];
  const top = [...(quality > 0 ? [`Quality: +${quality}%`] : []), ...props];
  if (top.length) sections.push(top);
  if (req > 0) sections.push([`Requires: Level ${req}`]);
  if (itemLevel > 0) sections.push([`Item Level: ${itemLevel}`]);
  for (const s of [runes, impl, expl]) if (s.length) sections.push(s);
  return sections.map((s) => s.join("\n")).join("\n--------\n");
}
