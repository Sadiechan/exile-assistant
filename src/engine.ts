// Recommendation engine for builds without a leveling guide.
//
// From the final build it reads a profile (attack or spell, weapons, damage
// types, how the skills reach enemies) and, for any character level, picks the
// best main skill you can already get and the supports that fit it, with
// alternatives and a one-line reason for each. Pure logic: no Tauri or DOM.

import metaJson from "../data/planner/leveling-meta.json";
import powerJson from "../data/skill-power.json";
import simJson from "../data/planner/leveling-sim.json";
import archetypeJson from "../data/planner/archetypes.json";
import { gemIndex, unlockOf, type GemDb, type GemInfo, type Planner } from "./planner";
import { maxGemLevel } from "./stage";

/** What 1.0 leveling guides use, from data/planner/leveling-meta.json. */
export interface MetaSkill {
  rating: "core" | "good" | "setup";
  from?: number;
  classes: string[];
  sources: string[];
  note: string;
  /** Skills that make this one stronger: name -> how. */
  pairs?: Record<string, string>;
  /** A setup skill: the skills it sets up (none: any skill). */
  for?: string[];
}
export interface LevelingMeta {
  sources: Record<string, { title: string; url: string; updated: string }>;
  classes: Record<string, { weapon: string | null; sources: string[]; spirit?: { name: string; from: number; note: string }[] }>;
  skills: Record<string, MetaSkill>;
  /** How skills feel to play, from players (+1 smooth or strong in practice, -1 clunky or weak). */
  feel: Record<string, { feel: number; note: string; sources: string[] } | string>;
}
export const META = metaJson as unknown as LevelingMeta;

/** Per gem level numbers from PoB, from data/skill-power.json (levels 1 to 20). */
/** What a build's strength comes from when it isn't the main skill's damage: data/planner/archetypes.json. */
export interface Archetype {
  id: string;
  name: string;
  /** The skill the build is built around (granted by the Ascendancy). */
  core: string;
  grantedBy: string;
  /** Character level guides switch to it. */
  from: number;
  how: string;
  scales: string[];
  /** Decay (or the core's own number) per Hit, by the core gem's level, from 1. */
  decayPerHit?: number[];
  /** Skills that feed the core, with why. */
  hitSkills: Record<string, string>;
  hitSupports: string[];
  coreSupports: string[];
  setup: Record<string, string>;
  notables: string[];
}
export const ARCHETYPES = (archetypeJson as unknown as { archetypes: Archetype[] }).archetypes;

/** The archetype your final build is built around, if any. */
export function archetypeOf(prof: Profile): Archetype | null {
  return ARCHETYPES.find((a) => prof.finalActives.has(a.core)) ?? null;
}

export interface SkillPower {
  /** Attacks: damage multiplier of a hit ("140% of base"). */
  mult?: number[];
  /** Attacks: attack speed modifier of the skill, in %. */
  spd?: number[];
  /** Spells: average base damage of a cast. */
  dmg?: number[];
  cast?: number;
  proj?: number;
}
const POWER = powerJson as Record<string, SkillPower>;

/** One PoB run from data/planner/leveling-sim.json. */
export interface SimRun {
  /** DPS against normal monsters with the clearing supports. */
  c: number;
  /** DPS against a boss with the boss supports. */
  b: number;
  /** Area radius in metres, projectiles. */
  a?: number;
  p?: number;
  cs?: string[];
  bs?: string[];
}
interface SimData {
  levels: number[];
  runs: Record<string, Record<string, Record<string, SimRun>>>;
  bases: Record<string, Record<string, string>>;
}
const SIM = simJson as unknown as SimData;

/** PoB run of a skill at the closest simulated level at or below `level`, with the best of the given weapons. */
export function simOf(skill: string, level: number, weapons: (string | null)[]): { run: SimRun; weapon: string | null; simLevel: number } | null {
  const simLevel = [...SIM.levels].reverse().find((l) => l <= level) ?? SIM.levels[0];
  if (simLevel == null) return null;
  let best: { run: SimRun; weapon: string | null; simLevel: number } | null = null;
  for (const w of weapons) {
    const run = SIM.runs[w ?? "spell"]?.[String(simLevel)]?.[skill];
    if (run && (!best || run.c + run.b > best.run.c + best.run.b)) best = { run, weapon: w, simLevel };
  }
  return best;
}

/** White weapon base PoB used for a weapon type at a level. */
export function simBase(weapon: string, level: number): string | null {
  const simLevel = [...SIM.levels].reverse().find((l) => l <= level) ?? SIM.levels[0];
  return SIM.bases[weapon]?.[String(simLevel)] ?? null;
}

/** Your own feel ratings from the app: skill name -> +1 or -1. */
export type Ratings = Record<string, number>;

export interface Power {
  /** Damage per second relative to the weapon (attacks) or base damage per second (spells). */
  index: number;
  gemLevel: number;
  text: string;
}

/** How hard a skill hits at a gem level, from PoB's numbers. */
export function powerOf(skillId: string | undefined, gemLevel: number): Power | null {
  const p = skillId ? POWER[skillId] : undefined;
  if (!p) return null;
  const i = Math.max(0, Math.min(gemLevel, 20) - 1);
  if (p.mult) {
    const mult = p.mult[i];
    const spd = p.spd?.[i] ?? 0;
    const parts = [`${Math.round(mult * 100)}% damage per hit`];
    if (spd) parts.push(`${spd > 0 ? "+" : ""}${spd}% attack speed`);
    if (p.proj) parts.push(`${p.proj} projectiles`);
    return { index: mult * (1 + spd / 100), gemLevel: i + 1, text: parts.join(", ") };
  }
  if (p.dmg) {
    const cast = p.cast ?? 1;
    const parts = [`${Math.round(p.dmg[i])} base damage per ${cast}s cast`];
    if (p.proj) parts.push(`${p.proj} projectiles`);
    return { index: p.dmg[i] / cast, gemLevel: i + 1, text: parts.join(", ") };
  }
  return null;
}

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
  /** Class of the build, as PoB names it (Monk, Shadow...). */
  cls: string;
  /** Weapon 1.0 guides level this class with, when it isn't one of the final weapons. */
  levelingWeapon: string | null;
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
  /** Main skill of the final build, when PoB marks one. */
  finalMain: string | null;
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
  /** A second skill for bosses, when PoB finds one much stronger there. */
  boss?: { name: string; why: string; supports: string[] };
  /** Skills that make the main one stronger (charges, Shock, Exposure). */
  setup: { name: string; why: string }[];
  /** Spirit skills leveling guides run at this point. */
  spirit: { name: string; why: string }[];
  /** Your final main skill: whether it is the best pick yet, and why not. */
  final?: { name: string; ready: boolean; why: string };
  /** Weapon to level with when the best skill needs one your final build doesn't use. */
  weapon?: { name: string; why: string };
  /** The build's core (an Ascendancy mechanic PoB doesn't calculate), once guides switch to it. */
  core?: { name: string; skill: string; how: string; scales: string[]; gemLevel: number; perHit?: number; hits: string[]; supports: string[]; notables: string[] };
}

export interface PlanStep {
  fromLevel: number;
  rec: Recommendation;
  /** The step where your final skill takes over: swap to it now. */
  swap?: boolean;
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
  if (!(g.type === "Attack" || g.type === "Spell" || g.type === "Minion")) return false;
  // Guides level with some skills tagged as triggers (Viper Strike): trust them.
  const meta = META.skills[g.name];
  if (meta && meta.rating !== "setup") return true;
  // A setup skill for given skills (Killing Palm's charges, Tempest Bell's
  // combo) can't carry you alone, whatever its PoB number says.
  if (meta?.for) return false;
  return !g.tags.some((t) => NOT_MAIN.includes(t));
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
  const classWeapon = META.classes[p.class]?.weapon ?? null;
  // Spell builds level with spells: a class weapon only matters for attack builds.
  const levelingWeapon = kind === "attack" && classWeapon && !weapons.includes(classWeapon) ? classWeapon : null;
  // PoB's main group can be a buff (Herald): the main skill is the damage skill with the most supports.
  const isDamage = (name: string) => {
    const g = find({ name, gem_id: null, skill_id: null });
    return !!g && isMainCandidate(g);
  };
  const marked = stage.groups.find((g) => g.isMain);
  const finalMain =
    (marked && isDamage(marked.main.name) ? marked.main.name : null) ??
    [...stage.groups].filter((g) => isDamage(g.main.name)).sort((a, b) => b.supports.length - a.supports.length)[0]?.main.name ??
    null;
  return { cls: p.class, levelingWeapon, finalMain, kind, weapons, damage, delivery, attribute, finalActives, finalSupports, finalGroups };
}

const ATTR_NAME: Record<string, string> = { str: "Strength", dex: "Dexterity", int: "Intelligence" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Level the campaign ends at: the planner's "Endgame" stage starts here too. */
const ENDGAME = 65;
/** Third support socket (Jeweller's Orbs from item level 25): a final skill needs it to feel like itself. */
const THIRD_SOCKET = 25;
/** A final skill takes over once it hits at least this hard, relative to the guides' skills. */
const WEAK_FINAL = 0.6;
/** Guides are a starting point; PoB's numbers (up to 60) weigh more. */
const META_POINTS = { core: 25, good: 15, setup: -20 } as const;

function scoreMain(g: GemInfo, prof: Profile, level: number, readyAt: Map<string, number>): Pick | null {
  const kindOk =
    (prof.kind === "attack" && g.type === "Attack") ||
    (prof.kind === "spell" && g.type === "Spell") ||
    (prof.kind === "minion" && g.type === "Minion");
  if (!kindOk) return null;
  const wanted = prof.weapons;
  const allowed = prof.levelingWeapon ? [...wanted, prof.levelingWeapon] : wanted;
  const own = weaponsOf(g);
  if (allowed.length && own.length && !own.some((w) => allowed.includes(w))) return null;

  const reasons: string[] = [];
  let score = 0;
  if (prof.finalActives.has(g.name)) {
    const ready = readyAt.get(g.name) ?? 1;
    if (level >= ready) {
      score += 100;
      reasons.push("your final skill, ready now");
    } else {
      score += 10;
      reasons.push(`your final skill, takes over at ${ready}`);
    }
  }
  const meta = META.skills[g.name];
  if (meta) {
    const ours = meta.classes.includes(prof.cls);
    if (meta.rating === "setup") {
      score += META_POINTS.setup;
      reasons.push(`guides use it as setup (${meta.note})`);
    } else if (!meta.from || level >= meta.from) {
      score += META_POINTS[meta.rating] * (ours ? 1 : 0.5);
      // A skill guides switch to later on replaces the early ones once it's there.
      if (meta.from && meta.from > 1) score += 10;
      reasons.push(`${ours ? `1.0 ${prof.cls}` : "1.0"} guides level with it` + (meta.from && meta.from > 1 ? ` from level ${meta.from}` : ""));
    }
  }
  // Damage types and delivery matter less than how hard it hits: capped.
  const dmg = g.tags.filter((t) => prof.damage.has(t));
  score += Math.min(16, dmg.reduce((s, t) => s + 8 * (prof.damage.get(t) ?? 0), 0));
  if (dmg.length) reasons.push(dmg.map(cap).join(" + ") + " like your build");
  const del = g.tags.filter((t) => prof.delivery.has(t));
  score += Math.min(6, del.reduce((s, t) => s + 3 * (prof.delivery.get(t) ?? 0), 0));
  if (own.length && wanted.length && own.some((w) => wanted.includes(w))) {
    // Your main weapon counts most: leveling with it means no weapon swap later.
    const best = Math.min(...own.map((w) => wanted.indexOf(w)).filter((i) => i >= 0));
    score += best === 0 ? 12 : 3;
    reasons.push(wanted[best]);
  } else if (prof.levelingWeapon && own.includes(prof.levelingWeapon)) {
    score += 8;
    reasons.push(`${prof.levelingWeapon}, the ${prof.cls} leveling weapon`);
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

/**
 * Level a final skill takes over. A skill guides level with: as soon as you
 * can cut it. A skill guides only use as setup while leveling (Ethereal
 * Knives): once the campaign is done. Any other: once it has three support
 * sockets and three of its final supports can be cut.
 */
export function readyLevel(name: string, prof: Profile, gems: GemDb, skills: SkillDb): number {
  const find = gemIndex(gems);
  const g = find({ name, gem_id: null, skill_id: null });
  const u = unlockOf(g);
  const own = u.kind === "level" ? u.level : 1;
  const meta = META.skills[name];
  if (meta?.rating === "setup") return Math.max(own, ENDGAME);
  if (meta) return Math.max(own, meta.from ?? 1);
  const fams = familiesOf(prof.finalGroups.get(name) ?? [], gems, skills);
  const famLevel = new Map<string, number>();
  for (const s of Object.values(gems)) {
    if (!s.support || !s.skillId) continue;
    const fam = skills[s.skillId]?.family?.[0] ?? s.name;
    if (!fams.has(fam)) continue;
    const su = unlockOf(s);
    if (su.kind !== "level") continue;
    famLevel.set(fam, Math.min(famLevel.get(fam) ?? Infinity, su.level));
  }
  const levels = [...famLevel.values()].sort((a, b) => a - b);
  const need = Math.min(3, levels.length);
  return Math.max(own, THIRD_SOCKET, need ? levels[need - 1] : 0);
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
export function recommend(level: number, prof: Profile, gems: GemDb, skills: SkillDb, ratings: Ratings = {}): Recommendation {
  const unlocked = (g: GemInfo) => {
    const u = unlockOf(g);
    return u.kind === "level" && u.level <= level;
  };
  const all = Object.values(gems);
  const readyAt = new Map([...prof.finalActives].map((n) => [n, readyLevel(n, prof, gems, skills)]));
  const byName = new Map<string, Pick>();
  const powers = new Map<string, Power>();
  const sims = new Map<string, NonNullable<ReturnType<typeof simOf>>>();
  const gemLevel = maxGemLevel(level);
  const allowed: (string | null)[] = prof.kind === "spell" ? [null] : [...prof.weapons, ...(prof.levelingWeapon ? [prof.levelingWeapon] : [])];
  for (const g of all) {
    if (g.support || !unlocked(g) || !isMainCandidate(g)) continue;
    const p = scoreMain(g, prof, level, readyAt);
    if (!p || (byName.get(p.name)?.score ?? -Infinity) >= p.score) continue;
    byName.set(p.name, p);
    const own = weaponsOf(g).filter((w) => allowed.includes(w));
    const sim = simOf(g.name, level, g.type === "Spell" ? [null] : own.length ? own : allowed);
    if (sim) sims.set(p.name, sim);
    const pw = powerOf(g.skillId ?? undefined, gemLevel);
    if (pw) powers.set(p.name, pw);
  }
  // How hard it hits, from Path of Building: up to 40 points for the best
  // clearing and 20 for the best boss damage among your options. Skills PoB
  // has no run for get the per-hit multiplier instead.
  const topC = Math.max(0, ...[...sims.values()].map((x) => x.run.c));
  const topB = Math.max(0, ...[...sims.values()].map((x) => x.run.b));
  const top = Math.max(0, ...[...powers.values()].map((p) => p.index));
  const strength = new Map<string, number>();
  for (const p of byName.values()) {
    const sim = sims.get(p.name);
    if (sim && topC > 0) {
      const c = sim.run.c / topC;
      const b = topB > 0 ? sim.run.b / topB : 0;
      strength.set(p.name, (2 * c + b) / 3);
      p.score += Math.round(40 * c + 20 * b);
      p.reasons.push(`PoB, gem level ${gemLevel}: clear ${Math.round(c * 100)}%, bosses ${Math.round(b * 100)}% of the best option`);
      continue;
    }
    const pw = powers.get(p.name);
    if (!pw || !top) {
      p.score += 15;
      continue;
    }
    strength.set(p.name, pw.index / top);
    p.score += Math.round(30 * (pw.index / top));
    p.reasons.push(`${pw.text} at gem level ${pw.gemLevel}`);
  }
  // How it feels to play: players' reports, and above all your own thumbs.
  for (const p of byName.values()) {
    const f = META.feel[p.name];
    if (f && typeof f !== "string") {
      p.score += 10 * f.feel;
      p.reasons.push(`players ${f.note.replace(/^players /, "")}`);
    }
    const mine = ratings[p.name];
    if (mine) {
      p.score += 30 * Math.sign(mine);
      p.reasons.push(mine > 0 ? "you liked it" : "you said it feels bad");
    }
  }
  // The build's core: PoB doesn't see it, so skills that feed it go first once guides switch to it.
  const arch = archetypeOf(prof);
  const coreOn = !!arch && level >= arch.from && all.some((g) => g.name === arch.core && !g.support);
  const coreHits = (name: string) => coreOn && !!arch!.hitSkills[name];
  if (coreOn) {
    for (const p of byName.values()) {
      if (!coreHits(p.name)) continue;
      p.score += 80;
      p.reasons.unshift(`your build's core (${arch!.core}): ${arch!.hitSkills[p.name]}`);
    }
  }
  // A final skill no guide levels with must also hit as hard, by PoB's numbers,
  // as the skills guides use: until then it waits.
  const metaPicks = [...byName.values()].filter((p) => META.skills[p.name] && META.skills[p.name].rating !== "setup" && strength.has(p.name));
  const bestMeta = metaPicks.sort((a, b) => strength.get(b.name)! - strength.get(a.name)!)[0];
  for (const p of byName.values()) {
    const ri = p.reasons.indexOf("your final skill, ready now");
    const st = strength.get(p.name);
    const leveler = META.skills[p.name] && META.skills[p.name].rating !== "setup";
    if (ri < 0 || leveler || !bestMeta || st == null || coreHits(p.name)) continue;
    const ratio = st / strength.get(bestMeta.name)!;
    if (ratio >= WEAK_FINAL) continue;
    // PoB runs every skill with a white weapon and no passives: a final skill
    // that needs its own gear, passives or Ascendancy stays behind until those
    // are in place, which only you can see.
    p.score -= 90;
    p.reasons[ri] = `your final skill, but with leveling gear it hits ${Math.round(ratio * 100)}% as hard as ${bestMeta.name}: swap once its weapon, passives and Ascendancy are in place`;
  }
  // On a tie, what you rated higher goes first.
  const mine = (n: string) => ratings[n] ?? 0;
  const mains = [...byName.values()].sort((a, b) => b.score - a.score || mine(b.name) - mine(a.name) || a.name.localeCompare(b.name)).slice(0, 4);

  let weapon: Recommendation["weapon"];
  let final: Recommendation["final"];
  if (prof.finalMain) {
    const fp = byName.get(prof.finalMain);
    const fg = all.find((g) => g.name === prof.finalMain && !g.support && g.tier > 0);
    const fu = unlockOf(fg);
    const why = fp?.reasons.find((r) => r.startsWith("your final skill")) ?? (fu.kind === "level" ? `can be cut from level ${fu.level}` : "not in your build yet");
    final = { name: prof.finalMain, ready: mains[0]?.name === prof.finalMain || (fp?.reasons.includes("your final skill, ready now") ?? false), why };
  }
  const bestInfo = mains[0] && all.find((g) => g.name === mains[0].name && !g.support && g.tier > 0);
  if (bestInfo && prof.levelingWeapon) {
    const own = weaponsOf(bestInfo);
    if (own.includes(prof.levelingWeapon) && !own.some((w) => prof.weapons.includes(w))) {
      weapon = { name: prof.levelingWeapon, why: `1.0 ${prof.cls} guides level with one, until your ${prof.weapons[0] ?? "final"} skills take over` };
    }
  }

  const sockets = socketsAt(level);
  let supports: Pick[] = [];
  let supportAlts: Pick[] = [];
  const bestGem = mains[0] && all.find((g) => g.name === mains[0].name && !g.support && g.tier > 0);
  const main = bestGem?.skillId ? skills[bestGem.skillId] : undefined;
  const mainSim = mains[0] ? sims.get(mains[0].name) : undefined;
  const finalReady = !!mains[0] && mains[0].reasons.includes("your final skill, ready now");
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
    const ranked = [...bestByFamily.values()]
      .filter((p) => p.reasons.length && p.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    // While leveling, PoB's own pick wins: it tried every support. Your final
    // skill keeps its final setup, which carries more than damage.
    // Builder rules PoB can't see: for clearing, an area skill keeps its area
    // (Concentrated Area goes to bosses), and nothing that locks the skill
    // behind moving first (Hit and Run) on the button you press all the time.
    const descOf = (name: string) => {
      const g = all.find((x) => x.name === name && x.support);
      return (g?.skillId && skills[g.skillId]?.description) || "";
    };
    const areaSkill = bestGem?.tags.includes("area") ?? false;
    const clunky = (name: string) => /\bcan only be used after\b|\busage condition\b/i.test(descOf(name));
    const shrinks = (name: string) => areaSkill && /\barea to be smaller\b|\bless area\b|\bsmaller area\b/i.test(descOf(name));
    const pob = !finalReady && mainSim ? (mainSim.run.cs ?? []).filter((n) => !clunky(n) && !shrinks(n)) : [];
    const pobBoss = !finalReady && mainSim ? (mainSim.run.bs ?? []).filter((n) => !pob.includes(n)) : [];
    const pick = (name: string, why: string): Pick => {
      const g = all.find((x) => x.name === name && x.support);
      const u = unlockOf(g);
      return { name, level: u.kind === "level" ? u.level : 1, reasons: [why], score: 0 };
    };
    const famOf = (name: string) => {
      const g = all.find((x) => x.name === name && x.support);
      return (g?.skillId && skills[g.skillId]?.family?.[0]) || name;
    };
    supports = pob.slice(0, sockets).map((n) => pick(n, "PoB's pick for clearing"));
    const taken = new Set(supports.map((x) => famOf(x.name)));
    // An area skill that clears gets a bigger area before anything else fills the sockets.
    const grows = (name: string) => areaSkill && /\bmaking it larger\b|\bmore area\b|\blarger area\b/i.test(descOf(name));
    const fill = [...ranked.filter((r) => grows(r.name)), ...ranked.filter((r) => !grows(r.name))];
    for (const r of fill) {
      if (supports.length >= sockets) break;
      if (clunky(r.name) || shrinks(r.name)) continue;
      if (!taken.has(famOf(r.name))) {
        supports.push(r);
        taken.add(famOf(r.name));
      }
    }
    // Supports that add Hits feed the core before anything that only adds damage.
    if (coreHits(mains[0].name)) {
      const feeds = arch!.hitSupports
        .map((n) => all.find((g) => g.name === n && g.support))
        .filter((g): g is GemInfo => !!g && unlocked(g) && !!g.skillId && !!skills[g.skillId] && canSupport(skills[g.skillId], main))
        .map((g) => pick(g.name, `more Hits, more ${arch!.core} Decay`));
      const fams = new Set(feeds.map((f) => famOf(f.name)));
      supports = [...feeds, ...supports.filter((x) => !fams.has(famOf(x.name)))].slice(0, sockets);
      taken.clear();
      for (const x of supports) taken.add(famOf(x.name));
    }
    supportAlts = [
      ...pobBoss.filter((n) => !clunky(n)).map((n) => pick(n, "PoB's pick for bosses")),
      ...ranked.filter((r) => !taken.has(famOf(r.name)) && !pobBoss.includes(r.name) && !clunky(r.name)),
    ].slice(0, 3);
  }

  // Bosses: a different skill when PoB finds one with much more boss damage.
  let boss: Recommendation["boss"];
  if (mainSim) {
    let best: { name: string; b: number; bs: string[] } | null = null;
    for (const [name, sim] of sims) {
      const p = byName.get(name);
      if (!p || name === mains[0].name || META.skills[name]?.rating === "setup") continue;
      if (!best || sim.run.b > best.b) best = { name, b: sim.run.b, bs: sim.run.bs ?? [] };
    }
    if (best && mainSim.run.b > 0 && best.b >= 1.3 * mainSim.run.b) {
      const more = Math.round((best.b / mainSim.run.b - 1) * 100);
      boss = { name: best.name, why: `PoB: ${more}% more boss damage than ${mains[0].name}`, supports: best.bs.slice(0, sockets) };
    }
  }

  // With the core on, bosses are about stacking Hits before you detonate.
  if (coreOn) {
    const other = Object.keys(arch!.hitSkills).find((n) => n !== mains[0]?.name && all.some((g) => g.name === n && !g.support && g.tier > 0 && unlocked(g)));
    // PoB's own boss pick doesn't see the core: no other suggestion until one feeds it.
    boss = other ? { name: other, why: arch!.hitSkills[other], supports: [] } : undefined;
  }

  // Setup skills: what guides pair with the main skill, when you can cut them.
  const setup: Recommendation["setup"] = [];
  if (coreOn) {
    for (const [name, why] of Object.entries(arch!.setup)) {
      const g = all.find((x) => x.name === name && !x.support && x.tier > 0);
      if (g && unlocked(g)) setup.push({ name, why });
    }
  }
  const pairs = mains[0] ? META.skills[mains[0].name]?.pairs ?? {} : {};
  for (const [name, why] of Object.entries(pairs)) {
    const g = all.find((x) => x.name === name && !x.support && x.tier > 0);
    if (g && unlocked(g)) setup.push({ name, why });
  }
  for (const [name, m] of Object.entries(META.skills)) {
    if (m.rating !== "setup" || !m.classes.includes(prof.cls) || setup.some((x) => x.name === name)) continue;
    if (m.for && !m.for.includes(mains[0]?.name ?? "")) continue;
    const g = all.find((x) => x.name === name && !x.support && x.tier > 0);
    if (!g || !unlocked(g)) continue;
    const own = weaponsOf(g);
    if (own.length && !own.some((w) => allowed.includes(w))) continue;
    setup.push({ name, why: m.note });
  }
  const spirit = (META.classes[prof.cls]?.spirit ?? []).filter((x) => x.from <= level).map((x) => ({ name: x.name, why: x.note }));

  let core: Recommendation["core"];
  if (coreOn) {
    core = {
      name: arch!.name,
      skill: arch!.core,
      how: arch!.how,
      scales: arch!.scales,
      gemLevel,
      perHit: arch!.decayPerHit?.[gemLevel - 1],
      hits: Object.keys(arch!.hitSkills),
      supports: arch!.coreSupports.filter((n) => all.some((g) => g.name === n && g.support && unlocked(g))),
      notables: arch!.notables,
    };
  }
  return { level, sockets, mains, supports, supportAlts, weapon, final, boss, setup: setup.slice(0, coreOn ? 4 : 3), spirit, core };
}

const key = (r: Recommendation) => [r.mains[0]?.name, r.boss?.name, ...r.supports.map((s) => s.name).sort()].join("|");

/** Leveling plan up to `toLevel`: a step every time the best setup changes. */
export function levelingPlan(prof: Profile, gems: GemDb, skills: SkillDb, toLevel = 65, ratings: Ratings = {}): PlanStep[] {
  const steps: PlanStep[] = [];
  let last = "";
  for (let lv = 1; lv <= toLevel; lv++) {
    const rec = recommend(lv, prof, gems, skills, ratings);
    const k = key(rec);
    if (k !== last) {
      const prev = steps[steps.length - 1]?.rec.mains[0]?.name;
      const now = rec.mains[0]?.name;
      const swap = !!now && prof.finalActives.has(now) && !!prev && !prof.finalActives.has(prev);
      steps.push(swap ? { fromLevel: lv, rec, swap } : { fromLevel: lv, rec });
      last = k;
    }
  }
  const swapAt = steps.find((s) => s.swap)?.fromLevel;
  for (const st of steps) {
    if (st.rec.weapon && swapAt && st.fromLevel < swapAt) st.rec.weapon.why += ` at level ${swapAt}`;
  }
  return steps;
}
