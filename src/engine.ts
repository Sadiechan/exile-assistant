// Recommendation engine for builds without a leveling guide.
//
// From the final build it reads a profile (attack or spell, weapons, damage
// types, how the skills reach enemies) and, for any character level, picks the
// best main skill you can already get and the supports that fit it, with
// alternatives and a one-line reason for each. Pure logic: no Tauri or DOM.

import { gemIndex, unlockOf, type GemDb, type GemInfo, type Planner } from "./planner";

/** One entry of data/skills.json. */
export interface SkillInfo {
  name: string;
  types: string[];
  support?: boolean;
  require?: string[];
  exclude?: string[];
  family?: string[];
  description?: string;
  /** Spirit a persistent skill reserves. */
  spirit?: number;
}

export type SkillDb = Record<string, SkillInfo>;

export interface Profile {
  kind: "attack" | "spell" | "minion";
  /** Weapons the final skills use, most used first. */
  weapons: string[];
  damage: Map<string, number>;
  delivery: Map<string, number>;
  attribute: string | null;
  finalActives: Set<string>;
  finalSupports: Set<string>;
  /** Supports each final skill uses: name of the active skill -> its supports. */
  finalGroups: Map<string, Set<string>>;
}

export interface Pick {
  name: string;
  /** Character level from which you can get it. */
  level: number;
  reasons: string[];
  score: number;
}

export interface Recommendation {
  level: number;
  sockets: number;
  /** Best first, then up to three alternatives. */
  mains: Pick[];
  /** Supports for the best main skill, as many as it has sockets. */
  supports: Pick[];
  /** Next-best supports, in case one of the above isn't at hand. */
  supportAlts: Pick[];
}

export interface PlanStep {
  fromLevel: number;
  rec: Recommendation;
}

const DAMAGE = ["physical", "fire", "cold", "lightning", "chaos"];
const DELIVERY = ["projectile", "melee", "area", "strike", "slam", "nova", "chaining", "minion", "totem", "trap", "grenade", "channelling"];
/** Skills you don't level with as your main damage. */
const NOT_MAIN = ["travel", "trigger", "meta", "buff", "persistent", "curse", "mark", "herald", "aura", "warcry", "banner"];
const IGNORED_WEAPONS = ["Any Martial Weapon", "Unarmed"];

/** PoB's skill type expressions: postfix lists with AND, OR and NOT. */
export function typesMatch(expr: string[], types: Set<string>): boolean {
  const stack: boolean[] = [];
  for (const t of expr) {
    if (t === "AND") {
      const b = stack.pop() ?? false;
      stack.push((stack.pop() ?? false) && b);
    } else if (t === "OR") {
      const b = stack.pop() ?? false;
      stack.push((stack.pop() ?? false) || b);
    } else if (t === "NOT") {
      stack.push(!(stack.pop() ?? false));
    } else {
      stack.push(types.has(t));
    }
  }
  return stack.some(Boolean);
}

export function canSupport(support: SkillInfo, active: SkillInfo): boolean {
  const types = new Set(active.types);
  if (support.require?.length && !typesMatch(support.require, types)) return false;
  if (support.exclude?.length && typesMatch(support.exclude, types)) return false;
  return true;
}

/** Support sockets by level: Jeweller's Orbs drop from item level 25, 45 and 65. */
export function socketsAt(level: number): number {
  return level >= 65 ? 5 : level >= 45 ? 4 : level >= 25 ? 3 : 2;
}

function bump(m: Map<string, number>, k: string) {
  m.set(k, (m.get(k) ?? 0) + 1);
}

function isMainCandidate(g: GemInfo): boolean {
  return (g.type === "Attack" || g.type === "Spell" || g.type === "Minion") && !g.tags.some((t) => NOT_MAIN.includes(t));
}

function weaponsOf(g: GemInfo): string[] {
  return (g.weapons ?? []).filter((w) => !IGNORED_WEAPONS.includes(w));
}

/** Reads what the final build wants from the last stage of the planner. */
export function profileOf(p: Planner, gems: GemDb): Profile {
  const find = gemIndex(gems);
  const stage = p.stages[p.stages.length - 1];
  const damage = new Map<string, number>();
  const delivery = new Map<string, number>();
  const attrs = new Map<string, number>();
  const weaponCount = new Map<string, number>();
  const finalActives = new Set<string>();
  const finalSupports = new Set<string>();
  const finalGroups = new Map<string, Set<string>>();
  let attacks = 0;
  let spells = 0;
  let minions = 0;
  for (const group of stage.groups) {
    for (const s of group.supports) finalSupports.add(s.name);
    finalActives.add(group.main.name);
    finalGroups.set(group.main.name, new Set(group.supports.map((x) => x.name)));
    const g = find({ name: group.main.name, gem_id: null, skill_id: null });
    if (!g || !isMainCandidate(g)) continue;
    if (g.type === "Attack") attacks++;
    else if (g.type === "Spell") spells++;
    else minions++;
    weaponsOf(g).forEach((w) => bump(weaponCount, w));
    g.tags.filter((t) => DAMAGE.includes(t)).forEach((t) => bump(damage, t));
    g.tags.filter((t) => DELIVERY.includes(t)).forEach((t) => bump(delivery, t));
    if (g.attribute) bump(attrs, g.attribute);
  }
  const kind = minions > attacks && minions > spells ? "minion" : spells > attacks ? "spell" : "attack";
  const attribute = [...attrs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const weapons = [...weaponCount].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  return { kind, weapons, damage, delivery, attribute, finalActives, finalSupports, finalGroups };
}

const ATTR_NAME: Record<string, string> = { str: "Strength", dex: "Dexterity", int: "Intelligence" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function scoreMain(g: GemInfo, prof: Profile): Pick | null {
  const kindOk =
    (prof.kind === "attack" && g.type === "Attack") ||
    (prof.kind === "spell" && g.type === "Spell") ||
    (prof.kind === "minion" && g.type === "Minion");
  if (!kindOk) return null;
  const wanted = prof.weapons;
  const own = weaponsOf(g);
  if (wanted.length && own.length && !own.some((w) => wanted.includes(w))) return null;

  const reasons: string[] = [];
  let score = 0;
  if (prof.finalActives.has(g.name)) {
    score += 100;
    reasons.push("in your final build");
  }
  const dmg = g.tags.filter((t) => prof.damage.has(t));
  score += dmg.reduce((s, t) => s + 8 * (prof.damage.get(t) ?? 0), 0);
  if (dmg.length) reasons.push(dmg.map(cap).join(" + ") + " like your build");
  const del = g.tags.filter((t) => prof.delivery.has(t));
  score += del.reduce((s, t) => s + 3 * (prof.delivery.get(t) ?? 0), 0);
  if (own.length && wanted.length) {
    // Your main weapon counts most: leveling with it means no weapon swap later.
    const best = Math.min(...own.map((w) => wanted.indexOf(w)).filter((i) => i >= 0));
    score += best === 0 ? 12 : 3;
    reasons.push(wanted[best]);
  }
  if (g.attribute && g.attribute === prof.attribute) {
    score += 4;
    reasons.push(ATTR_NAME[g.attribute] ?? g.attribute);
  }
  if (g.tags.includes("payoff") || g.tags.includes("detonator")) {
    score -= 6; // needs another skill to set it up
    reasons.push("needs a setup skill");
  }
  score += g.tier; // higher tiers hit harder at the same level
  const u = unlockOf(g);
  return { name: g.name, level: u.kind === "level" ? u.level : 1, reasons, score };
}

const CONDITIONAL = /\bif you have\b|\bconsume an? corpse|\bon low life\b|\bwhile you are\b|\bfrom farther away\b|\bif you move\b/i;
const MORE_DAMAGE = /\bmore\b[^.]*\bdamage\b|\bpenetrat|\bmastery\b|\bboosting its\b/i;
const FASTER = /\b(attack|cast) faster\b|\bmore (attack|cast) speed\b/i;
const CLEAR = /\bfork|\bchain|\bpierce|\bsplit|\badditional projectile|\barea of effect\b/i;
/** Supports that hurt a skill you press all the time: a long cooldown, or a payoff with nothing to set it up. */
const COOLDOWN = /\bgain a long cooldown\b|\bcooldown\b(?![^.]*already)/i;
const DAMAGE_WORD: Record<string, string> = { physical: "physical", fire: "fire", cold: "cold", lightning: "lightning", chaos: "chaos" };

/**
 * Score of a support for one skill. Hard rules first: it must use a damage
 * type the skill deals, and it must not put a cooldown on the skill you clear
 * with. Then: in this skill's final setup (+100), more damage (+20), faster
 * attacks or casts (+15), more targets hit (+8), elsewhere in your build (+15),
 * and higher tiers. Situational supports and payoffs lose points.
 * Returns null when the support doesn't fit at all.
 */
/** Supports of the same family (Rapid Attacks I, II, III) count as the same support. */
export interface Families {
  setup: Set<string>;
  build: Set<string>;
}

function familiesOf(names: Iterable<string>, gems: GemDb, skills: SkillDb): Set<string> {
  const find = gemIndex(gems);
  const out = new Set<string>();
  for (const n of names) {
    const g = find({ name: n, gem_id: null, skill_id: null });
    const fam = g?.skillId ? skills[g.skillId]?.family?.[0] : undefined;
    out.add(fam ?? n);
  }
  return out;
}

function scoreSupport(g: GemInfo, info: SkillInfo, main: SkillInfo, prof: Profile, fams?: Families): Pick | null {
  const reasons: string[] = [];
  let score = 0;
  const fam = info.family?.[0] ?? g.name;
  const inSetup = (prof.finalGroups.get(main.name)?.has(g.name) ?? false) || (fams?.setup.has(fam) ?? false);
  const desc = info.description ?? "";
  const mainTypes = new Set(main.types.map((t) => t.toLowerCase()));
  const deals = (t: string) => (t === "elemental" ? ["fire", "cold", "lightning"].some((e) => mainTypes.has(e)) : mainTypes.has(t));

  // A support that needs a damage type the skill doesn't deal does nothing.
  const typed = desc.match(/\bmore (physical|fire|cold|lightning|chaos|elemental) damage/i)?.[1].toLowerCase();
  const needs = desc.match(/\bdeal (physical|fire|cold|lightning|chaos) damage\b/i)?.[1].toLowerCase();
  const elems = g.tags.filter((t) => DAMAGE_WORD[t]);
  const fitsDamage = (!typed || deals(typed)) && (!needs || deals(needs)) && (!elems.length || elems.some(deals));
  // Damage over time only helps skills that deal it; "at the expense of all other
  // damage types" throws away part of a skill that deals more than one.
  const dot = /\bdamage over time\b/i.test(desc) && !mainTypes.has("damageovertime");
  const otherTypes = Object.keys(DAMAGE_WORD).filter((t) => mainTypes.has(t));
  const narrows = /\bat the expense of all other damage types\b/i.test(desc) && otherTypes.length > 1;
  if ((!fitsDamage || dot || narrows) && !inSetup) return null;
  if (COOLDOWN.test(desc) && !inSetup) return null;

  if (inSetup) {
    score += 100;
    reasons.push(`your final ${main.name} setup`);
  } else if (prof.finalSupports.has(g.name) || fams?.build.has(fam)) {
    score += 15;
    reasons.push("in your final build");
  }
  if (MORE_DAMAGE.test(desc)) {
    score += 20;
    reasons.push("more damage");
  }
  if (FASTER.test(desc)) {
    score += 15;
    reasons.push("faster");
  }
  if (CLEAR.test(desc)) {
    score += 8;
    reasons.push("hits more enemies");
  }
  if (elems.some(deals)) {
    score += 10;
    reasons.push(`uses your ${elems.filter(deals).join("/")} damage`);
  }
  if (CONDITIONAL.test(desc)) {
    score -= 15; // only pays off in some situations
    reasons.push("situational");
  }
  if (g.tags.includes("payoff") && !inSetup) {
    score -= 20; // needs something else in the build to set it up
    reasons.push("needs a setup");
  }
  score += 2 * g.tier;
  const u = unlockOf(g);
  return { name: g.name, level: u.kind === "level" ? u.level : 1, reasons, score };
}

/** Best main skill and supports for a character level. */
export function recommend(level: number, prof: Profile, gems: GemDb, skills: SkillDb): Recommendation {
  const unlocked = (g: GemInfo) => {
    const u = unlockOf(g);
    return u.kind === "level" && u.level <= level;
  };
  const all = Object.values(gems);
  const byName = new Map<string, Pick>();
  for (const g of all) {
    if (g.support || !unlocked(g) || !isMainCandidate(g)) continue;
    const p = scoreMain(g, prof);
    if (p && (byName.get(p.name)?.score ?? -Infinity) < p.score) byName.set(p.name, p);
  }
  const mains = [...byName.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 4);

  const sockets = socketsAt(level);
  let supports: Pick[] = [];
  let supportAlts: Pick[] = [];
  const bestGem = mains[0] && all.find((g) => g.name === mains[0].name && !g.support && g.tier > 0);
  const main = bestGem?.skillId ? skills[bestGem.skillId] : undefined;
  if (main) {
    const fams: Families = {
      setup: familiesOf(prof.finalGroups.get(main.name) ?? [], gems, skills),
      build: familiesOf(prof.finalSupports, gems, skills),
    };
    const bestByFamily = new Map<string, Pick>();
    for (const g of all) {
      if (!g.support || !unlocked(g) || !g.skillId) continue;
      const info = skills[g.skillId];
      if (!info?.support || !canSupport(info, main)) continue;
      const p = scoreSupport(g, info, main, prof, fams);
      if (!p) continue;
      const fam = info.family?.[0] ?? g.name;
      if ((bestByFamily.get(fam)?.score ?? -Infinity) < p.score) bestByFamily.set(fam, p);
    }
    // A support with no reason to be there is left out rather than filling a socket.
    const ranked = [...bestByFamily.values()].filter((p) => p.reasons.length && p.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    supports = ranked.slice(0, sockets);
    supportAlts = ranked.slice(sockets, sockets + 3);
  }
  return { level, sockets, mains, supports, supportAlts };
}

const key = (r: Recommendation) => [r.mains[0]?.name, ...r.supports.map((s) => s.name).sort()].join("|");

/** Leveling plan up to `toLevel`: a step every time the best setup changes. */
export function levelingPlan(prof: Profile, gems: GemDb, skills: SkillDb, toLevel = 65): PlanStep[] {
  const steps: PlanStep[] = [];
  let last = "";
  for (let lv = 1; lv <= toLevel; lv++) {
    const rec = recommend(lv, prof, gems, skills);
    const k = key(rec);
    if (k !== last) {
      steps.push({ fromLevel: lv, rec });
      last = k;
    }
  }
  return steps;
}
