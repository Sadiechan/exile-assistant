// Stage checks: what keeps a build strong at each point of the campaign,
// beyond which gems to use. Main skill gem level, resistances after each
// act's penalty, and the Spirit skills of the final build you can run.
// Pure logic: no Tauri or DOM.

import stats from "../data/planner/campaign-stats.json";
import type { SkillDb } from "./engine";
import { gemIndex, unlockOf, type GemDb, type Planner } from "./planner";

export type Element = "fire" | "cold" | "lightning";
const ELEMENTS: Element[] = ["fire", "cold", "lightning"];

/** Highest gem level a character of this level can use. */
export function maxGemLevel(charLevel: number): number {
  let g = 1;
  stats.gemLevelRequirement.forEach((req, i) => {
    if (req <= charLevel) g = i + 1;
  });
  return g;
}

/** Character level a gem level needs. */
export function gemLevelRequirement(gemLevel: number): number {
  return stats.gemLevelRequirement[Math.min(gemLevel, stats.gemLevelRequirement.length) - 1] ?? 0;
}

/** Where you are: the act (null in the endgame or when unknown) and the area level. */
export interface Where {
  act: number | null;
  areaLevel: number;
}

const reached = (r: { act: number; areaLevel: number }, w: Where) =>
  w.act == null ? w.areaLevel >= 65 || r.areaLevel <= w.areaLevel : r.act < w.act || (r.act === w.act && r.areaLevel <= w.areaLevel);

export interface ResistCheck {
  penalty: number;
  /** Resistance each element already has from quest rewards. */
  fromQuests: Record<Element, number>;
  /** Resistance you need from gear and passives: to stop being negative, and to reach the cap. */
  forZero: Record<Element, number>;
  forCap: Record<Element, number>;
}

export function resistsAt(w: Where): ResistCheck {
  const pen = stats.resistPenalty as Record<string, number>;
  const penalty = w.act == null ? (w.areaLevel >= 65 ? pen.endgame : 0) : pen[String(w.act)] ?? pen.endgame;
  const fromQuests = { fire: 0, cold: 0, lightning: 0 } as Record<Element, number>;
  for (const r of stats.resists as { act: number; areaLevel: number; fire?: number; cold?: number; lightning?: number }[]) {
    if (!reached(r, w)) continue;
    for (const e of ELEMENTS) fromQuests[e] += Number(r[e] ?? 0);
  }
  const forZero = {} as Record<Element, number>;
  const forCap = {} as Record<Element, number>;
  for (const e of ELEMENTS) {
    forZero[e] = Math.max(0, -penalty - fromQuests[e]);
    forCap[e] = Math.max(0, stats.resistCap - penalty - fromQuests[e]);
  }
  return { penalty, fromQuests, forZero, forCap };
}

/** Spirit from quest rewards so far (gear can add more). */
export function questSpiritAt(w: Where): number {
  return stats.spirit.filter((r) => reached(r, w)).reduce((s, r) => s + r.spirit, 0);
}

export interface SpiritSkill {
  name: string;
  spirit: number;
  level: number;
}

/** Persistent skills of the final build that cost Spirit, cheapest first. */
export function spiritSkills(p: Planner, gems: GemDb, skills: SkillDb): SpiritSkill[] {
  const find = gemIndex(gems);
  const last = p.stages[p.stages.length - 1];
  const seen = new Map<string, SpiritSkill>();
  for (const g of last.groups) {
    const info = find({ name: g.main.name, gem_id: null, skill_id: null });
    const cost = info?.skillId ? skills[info.skillId]?.spirit : undefined;
    if (!info || !cost) continue;
    const u = unlockOf(info);
    seen.set(info.name, { name: info.name, spirit: cost, level: u.kind === "level" ? u.level : 1 });
  }
  return [...seen.values()].sort((a, b) => a.spirit - b.spirit || a.level - b.level);
}

/** Which Spirit skills fit in the quest Spirit you have, at your level. */
export function spiritPlan(list: SpiritSkill[], spirit: number, level: number) {
  const use: SpiritSkill[] = [];
  let left = spirit;
  for (const s of list) {
    if (s.level <= level && s.spirit <= left) {
      use.push(s);
      left -= s.spirit;
    }
  }
  return { use, left, waiting: list.filter((s) => !use.includes(s)) };
}

export interface Check {
  label: string;
  text: string;
  /** "warn" when there is something to do now. */
  tone: "ok" | "warn";
}

/** The checks shown for a stage, short enough for the overlay. */
export function stageChecks(opts: {
  level: number;
  where: Where;
  mainSkill: string | null;
  kind: "attack" | "spell" | "minion" | null;
  spirit: SpiritSkill[];
}): Check[] {
  const { level, where, mainSkill, kind, spirit } = opts;
  const out: Check[] = [];

  const g = maxGemLevel(level);
  const nextReq = gemLevelRequirement(g + 1);
  out.push({
    label: "Gem level",
    text:
      `${mainSkill ?? "Main skill"} up to level ${g}` +
      (g < 20 ? ` (${g + 1} at ${nextReq})` : "") +
      ". Use every higher Uncut Skill Gem on it: gem level is most of your damage.",
    tone: "ok",
  });

  const r = resistsAt(where);
  const zero = ELEMENTS.filter((e) => r.forZero[e] > 0);
  const capText = ELEMENTS.map((e) => `${r.forCap[e]}% ${e}`).join(", ");
  out.push({
    label: "Resists",
    text:
      (r.penalty ? `${r.penalty}% here. ` : "No penalty yet. ") +
      (zero.length ? `Gear needs at least ${zero.map((e) => `${r.forZero[e]}% ${e}`).join(", ")} to stay above 0. ` : "") +
      `Cap (75%): ${capText}.`,
    tone: zero.length ? "warn" : "ok",
  });

  if (spirit.length) {
    const have = questSpiritAt(where);
    const p = spiritPlan(spirit, have, level);
    const parts: string[] = [];
    if (p.use.length) parts.push(`Run ${p.use.map((s) => `${s.name} (${s.spirit})`).join(", ")}`);
    if (p.waiting.length) {
      const w = p.waiting[0];
      parts.push(
        w.level > level
          ? `${w.name} from level ${w.level}`
          : `${w.name} needs ${w.spirit - p.left} more Spirit (sceptre, amulet or body armour)`,
      );
    }
    out.push({ label: "Spirit", text: `${have} from quests. ${parts.join(". ")}.`, tone: p.use.length < spirit.filter((s) => s.level <= level).length ? "warn" : "ok" });
  }

  if (kind) {
    out.push({
      label: "Gear",
      text:
        kind === "attack"
          ? "Your weapon is most of your damage: check vendors in every town."
          : kind === "spell"
            ? "Look for +levels to spell skills on wands, staves and foci at every vendor."
            : "Look for +levels to minion skills on sceptres, helmets and body armour.",
      tone: "ok",
    });
  }
  return out;
}

