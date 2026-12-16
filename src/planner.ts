// Build planner logic: no Tauri or DOM here, so it can be tested.

import unlocks from "../data/planner/gem-unlocks.json";
import type { TreeTarget } from "./tree";

/** Build as returned by the Rust `import_build` command. */
export interface PobGem {
  name: string;
  gem_id: string | null;
  skill_id: string | null;
  level: number;
  quality: number;
  enabled: boolean;
}

export interface PobGroup {
  label: string;
  slot: string | null;
  enabled: boolean;
  gems: PobGem[];
}

export interface PobBuild {
  class: string;
  ascendancy: string | null;
  level: number;
  main_group: number | null;
  active_skill_set: number;
  skill_sets: { title: string; groups: PobGroup[] }[];
  active_tree: number;
  trees: { title: string; nodes: number[] }[];
  /** Equipped items, by PoB slot name, in PoB's item text. */
  items?: { slot: string; text: string }[];
  notes: string;
}

/** One entry of data/gems.json. */
export interface GemInfo {
  name: string;
  type: string;
  support: boolean;
  tier: number;
  skillId?: string | null;
  tags: string[];
  attribute: string | null;
  weapons?: string[];
}

export type GemDb = Record<string, GemInfo>;

/** When a gem can first be obtained. */
export type Unlock =
  | { kind: "level"; level: number }
  /** Tier 0: granted by items, the ascendancy, or lineage supports. */
  | { kind: "special" }
  | { kind: "unknown" };

export interface PlanGem {
  name: string;
  support: boolean;
  type: string;
  unlock: Unlock;
}

export interface PlanGroup {
  main: PlanGem;
  supports: PlanGem[];
  isMain: boolean;
}

export interface Stage {
  title: string;
  fromLevel: number;
  groups: PlanGroup[];
}

export interface Planner {
  class: string;
  ascendancy: string | null;
  buildLevel: number;
  stages: Stage[];
  /** Passive tree nodes the build wants, with planner levels when known. */
  tree: TreeTarget[];
  name?: string;
}

const skillTierLevel = unlocks.uncutSkillGemItemLevel as Record<string, number>;
const supportTierLevel = unlocks.supportTierItemLevel as Record<string, number>;

/** Lookup by game id, then skill id, then name: old PoB exports use other gem ids. */
export function gemIndex(db: GemDb) {
  const bySkill = new Map<string, GemInfo>();
  const byName = new Map<string, GemInfo>();
  for (const g of Object.values(db)) {
    if (g.skillId) bySkill.set(g.skillId, g);
    // Some names repeat (item-granted variants have tier 0): keep the gem you can cut.
    const key = g.name.toLowerCase();
    const seen = byName.get(key);
    if (!seen || (seen.tier <= 0 && g.tier > 0)) byName.set(key, g);
  }
  return (gem: Pick<PobGem, "name" | "gem_id" | "skill_id">): GemInfo | undefined =>
    (gem.gem_id ? db[gem.gem_id] : undefined) ??
    (gem.skill_id ? bySkill.get(gem.skill_id) : undefined) ??
    byName.get(gem.name.toLowerCase());
}

/** Character level at which a gem becomes obtainable, using drop item level as a proxy. */
export function unlockOf(info: GemInfo | undefined): Unlock {
  if (!info) return { kind: "unknown" };
  if (info.tier <= 0) return { kind: "special" };
  const table = info.support ? supportTierLevel : skillTierLevel;
  const level = table[String(info.tier)];
  return level != null ? { kind: "level", level } : { kind: "unknown" };
}

/** Level a skill set starts at, from titles like "Lvl 30", "Level 12-24", "Act 3" or "Endgame". */
export function levelFromTitle(title: string): number | null {
  const t = title.toLowerCase();
  const lvl = t.match(/(?:lvl|level|lv|l)\s*\.?\s*(\d{1,3})/);
  if (lvl) return Number(lvl[1]);
  const act = t.match(/\bact\s*(\d)/);
  if (act) return ACT_START[Number(act[1])] ?? null;
  if (/end\s*game|maps?\b|atlas/.test(t)) return 65;
  const bare = t.match(/^\s*(\d{1,3})\b/);
  if (bare) return Number(bare[1]);
  return null;
}

/** First area level of each act in PoE 2 1.0 (from the MVP plan). */
const ACT_START: Record<number, number> = { 1: 1, 2: 16, 3: 33, 4: 46, 5: 54, 6: 61 };

/** Groups that come from items (weapon default attacks and the like) are not planned. */
function plannable(g: PobGroup): boolean {
  return g.enabled && g.slot == null && g.gems.some((x) => x.enabled);
}

export function toPlanner(build: PobBuild, db: GemDb): Planner {
  const find = gemIndex(db);
  const plan = (gem: PobGem): PlanGem => {
    const info = find(gem);
    return {
      name: info?.name ?? gem.name,
      support: info?.support ?? /\b(I|II|III)$/.test(gem.name),
      type: info?.type ?? "",
      unlock: unlockOf(info),
    };
  };

  const sets = build.skill_sets.length ? build.skill_sets : [{ title: "", groups: [] }];
  const stages = sets.map((set, i): Stage => {
    const mainIdx = i + 1 === build.active_skill_set ? (build.main_group ?? 1) - 1 : 0;
    const groups: PlanGroup[] = [];
    set.groups.forEach((g, gi) => {
      if (!plannable(g)) return;
      const gems = g.gems.filter((x) => x.enabled).map(plan);
      const main = gems.find((x) => !x.support) ?? gems[0];
      groups.push({ main, supports: gems.filter((x) => x !== main), isMain: gi === mainIdx });
    });
    if (!groups.some((g) => g.isMain) && groups[0]) groups[0].isMain = true;
    groups.sort((a, b) => Number(b.isMain) - Number(a.isMain));
    return { title: set.title || (sets.length === 1 ? "Final build" : `Set ${i + 1}`), fromLevel: 0, groups };
  });

  // Titles give start levels; the first stage always starts at 1, and stages
  // without a level start right after the previous one.
  let prev = 0;
  stages.forEach((s, i) => {
    const t = levelFromTitle(s.title);
    s.fromLevel = i === 0 ? 1 : Math.max(t ?? prev + 1, prev + 1);
    prev = s.fromLevel;
  });

  return { class: build.class, ascendancy: build.ascendancy, buildLevel: build.level, stages, tree: treeTargets(build) };
}

/**
 * Tree nodes from the PoB's tree specs. With several specs (leveling trees
 * titled "Lvl 30" and so on), a node gets the level of the first spec that has it.
 */
export function treeTargets(build: PobBuild): TreeTarget[] {
  const specs = build.trees;
  if (!specs.length) return [];
  const last = specs[specs.length - 1];
  if (specs.length === 1) return last.nodes.map((id) => ({ id }));
  const first = new Map<number, number>();
  let prev = 0;
  specs.forEach((spec, i) => {
    const lv = i === 0 ? 1 : Math.max(levelFromTitle(spec.title) ?? prev + 1, prev + 1);
    prev = lv;
    for (const id of spec.nodes) if (!first.has(id)) first.set(id, lv);
  });
  return last.nodes.map((id) => ({ id, from: first.get(id) }));
}

export function stageFor(p: Planner, level: number): number {
  let idx = 0;
  p.stages.forEach((s, i) => {
    if (s.fromLevel <= level) idx = i;
  });
  return idx;
}

export function available(gem: PlanGem, level: number): boolean | null {
  if (gem.unlock.kind === "level") return gem.unlock.level <= level;
  return null;
}

/** Gems of a stage that are not obtainable yet, soonest first. */
export function upcoming(stage: Stage, level: number): { gem: PlanGem; level: number }[] {
  const seen = new Set<string>();
  const out: { gem: PlanGem; level: number }[] = [];
  for (const g of stage.groups) {
    for (const gem of [g.main, ...g.supports]) {
      if (gem.unlock.kind !== "level" || gem.unlock.level <= level || seen.has(gem.name)) continue;
      seen.add(gem.name);
      out.push({ gem, level: gem.unlock.level });
    }
  }
  return out.sort((a, b) => a.level - b.level || a.gem.name.localeCompare(b.gem.name));
}

/** What changes between two stages: gems to add and gems to drop. */
export function stageDiff(from: Stage, to: Stage): { add: string[]; drop: string[] } {
  const names = (s: Stage) => new Set(s.groups.flatMap((g) => [g.main.name, ...g.supports.map((x) => x.name)]));
  const a = names(from);
  const b = names(to);
  return { add: [...b].filter((n) => !a.has(n)), drop: [...a].filter((n) => !b.has(n)) };
}
