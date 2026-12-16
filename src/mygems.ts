// Your skill gems, from Ctrl+C in the game: each skill with its level, quality
// and the supports socketed in it. PoB needs these to give real numbers.
// Pure logic: no Tauri or DOM.

import type { GemInfo } from "./planner";

export interface MyGem {
  name: string;
  level: number;
  quality: number;
}

export interface MySkill {
  main: MyGem;
  supports: MyGem[];
}

export interface MyGems {
  skills: MySkill[];
  /** Index of the skill new supports go into, and the one PoB rates (main skill). */
  current: number;
}

export type GemCopy = MyGem & { support: boolean };

const num = (re: RegExp, text: string) => Number(text.match(re)?.[1] ?? NaN);

/**
 * Text the game writes when you copy a gem. Returns null for anything else.
 * `find` looks a name up in gems.json, to tell supports from skills.
 */
export function parseGem(text: string, find: (name: string) => GemInfo | undefined): GemCopy | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const at = lines.findIndex((l) => l === "Rarity: Gem");
  if (at < 0) return null;
  const name = lines[at + 1];
  if (!name || name.startsWith("--")) return null;
  const cls = lines.find((l) => l.startsWith("Item Class:"))?.slice(11).trim() ?? "";
  const info = find(name);
  const support = /support/i.test(cls) || (info?.support ?? false);
  const level = num(/^Level:\s*(\d+)/m, text);
  const quality = num(/^Quality:\s*\+?(\d+)%/m, text);
  return { name: info?.name ?? name, support, level: Number.isFinite(level) ? level : 1, quality: Number.isFinite(quality) ? quality : 0 };
}

/** Supports of one family ("Magnified Area I" and "II") can't share a skill. */
export function family(name: string): string {
  return name.replace(/\s+(I|II|III|IV|V)$/, "").toLowerCase();
}

/**
 * A copied skill gem becomes your current skill (updating its level and
 * quality if you already had it). A copied support goes into the current
 * skill, replacing one of the same family.
 */
export function addGem(state: MyGems, gem: GemCopy): MyGems {
  const skills = state.skills.map((s) => ({ main: s.main, supports: [...s.supports] }));
  const { support, ...g } = gem;
  if (!support) {
    const i = skills.findIndex((s) => s.main.name === g.name);
    if (i >= 0) {
      skills[i].main = g;
      return { skills, current: i };
    }
    skills.push({ main: g, supports: [] });
    return { skills, current: skills.length - 1 };
  }
  const cur = skills[state.current];
  if (!cur) return state;
  const f = family(g.name);
  const j = cur.supports.findIndex((s) => family(s.name) === f);
  if (j >= 0) cur.supports[j] = g;
  else cur.supports.push(g);
  return { skills, current: state.current };
}

export function removeSkill(state: MyGems, i: number): MyGems {
  const skills = state.skills.filter((_, k) => k !== i);
  const current = Math.min(state.current > i ? state.current - 1 : state.current, Math.max(skills.length - 1, 0));
  return { skills, current };
}

export function removeSupport(state: MyGems, i: number, name: string): MyGems {
  const skills = state.skills.map((s, k) => (k === i ? { main: s.main, supports: s.supports.filter((x) => x.name !== name) } : s));
  return { skills, current: state.current };
}

/** One skill as a PoB socket group, as PoB's own "copy skill" writes it. */
export function pobSkillText(s: MySkill): string {
  return [s.main, ...s.supports].map((g) => `${g.name} ${g.level}/${g.quality}  1`).join("\n");
}

/** PoB socket groups, the current (main) skill first. */
export function pobSkills(state: MyGems): string[] {
  const cur = state.skills[state.current];
  return [cur, ...state.skills.filter((s) => s !== cur)].filter(Boolean).map((s) => pobSkillText(s!));
}

export const MY_GEMS_STORE = "exile-assistant.my-gems";

/** Your copied gems, as the Gear tab saved them. */
export function loadMyGems(): MyGems {
  try {
    const g = JSON.parse(localStorage.getItem(MY_GEMS_STORE) ?? "") as MyGems;
    return Array.isArray(g.skills) ? g : { skills: [], current: 0 };
  } catch {
    return { skills: [], current: 0 };
  }
}

/** A PoB gem, as the Rust import returns it. */
interface PobGemLike {
  name: string;
  gem_id: string | null;
  skill_id: string | null;
  level: number;
  quality: number;
  enabled: boolean;
}

/**
 * Your gems from a PoB build's skill groups: each enabled group with a skill
 * gem becomes a skill with its supports. `main` (1-based, PoB's main group) is current.
 * Groups an item grants are left out.
 */
export function gemsFromPob(
  groups: { enabled: boolean; slot?: string | null; gems: PobGemLike[] }[],
  main: number | null,
  find: (g: PobGemLike) => GemInfo | undefined,
): MyGems {
  const skills: MySkill[] = [];
  let current = 0;
  groups.forEach((grp, i) => {
    // Skills an item grants (the weapon's Dagger Stab) aren't gems you socket.
    if (!grp.enabled || grp.slot) return;
    const gems = grp.gems.filter((g) => g.enabled);
    const isSupport = (g: PobGemLike) => find(g)?.support ?? /support/i.test(g.name);
    const skill = gems.find((g) => !isSupport(g));
    if (!skill) return;
    const mine = (g: PobGemLike): MyGem => ({ name: find(g)?.name ?? g.name, level: g.level, quality: g.quality });
    if (main === i + 1) current = skills.length;
    skills.push({ main: mine(skill), supports: gems.filter((g) => g !== skill && isSupport(g)).map(mine) });
  });
  return { skills, current };
}
