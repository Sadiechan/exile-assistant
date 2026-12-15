// Reads PoE 2 Build Planner files (*.build), the format the game's own Build
// Planner uses and that maxroll, mobalytics and poe.ninja export.
// Format: https://www.pathofexile.com/developer/docs/game (Version 1, experimental).

import { gemIndex, unlockOf, type GemDb, type PlanGem, type PlanGroup, type Planner, type Stage } from "./planner";
import type { TreeData, TreeTarget } from "./tree";

type Interval = number | number[] | undefined;

interface BuildRef {
  id: string;
  level_interval?: Interval;
  additional_text?: string;
}

interface BuildSkill extends BuildRef {
  support_skills?: (string | BuildRef)[];
}

interface BuildPassive extends BuildRef {
  weapon_set?: number;
}

export interface BuildFile {
  name: string;
  author?: string;
  link?: string;
  description?: string;
  ascendancy?: string;
  passives?: (string | BuildPassive)[];
  skills?: (string | BuildSkill)[];
}

const ref = <T extends BuildRef>(x: string | T): T => (typeof x === "string" ? ({ id: x } as T) : x);

/** `level_interval` is one level (from then on) or [from, to]. */
export function interval(i: Interval): [number, number] {
  if (i == null) return [1, Infinity];
  if (typeof i === "number") return [Math.max(1, i), Infinity];
  const [a, b] = i;
  return [Math.max(1, a ?? 1), b == null || b <= 0 ? Infinity : b];
}

const within = (i: Interval, level: number) => {
  const [a, b] = interval(i);
  return a <= level && level <= b;
};

export function parseBuildFile(text: string): BuildFile {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new Error("Not a Build Planner file (invalid JSON).");
  }
  const b = data as BuildFile;
  if (!b || typeof b !== "object" || typeof b.name !== "string") throw new Error("Not a Build Planner file (no name).");
  return b;
}

function classOf(tree: TreeData, ascendancy?: string): string | null {
  if (!ascendancy) return null;
  for (const [cls, ascs] of Object.entries(tree.classes)) if (ascs.includes(ascendancy)) return cls;
  return null;
}

export function buildFileToPlanner(b: BuildFile, gems: GemDb, tree: TreeData): Planner {
  const find = gemIndex(gems);
  const lookup = (id: string) => {
    // Some files write Metadata/Items/Gem/ instead of Gems/.
    const fixed = id.replace("/Items/Gem/", "/Items/Gems/");
    return gems[id] ?? gems[fixed] ?? find({ name: id.split("/").pop()!.replace(/^(Skill|Support)Gem/, ""), gem_id: null, skill_id: null });
  };
  const plan = (id: string): PlanGem => {
    const info = lookup(id);
    return { name: info?.name ?? id.split("/").pop()!, support: info?.support ?? false, type: info?.type ?? "", unlock: unlockOf(info) };
  };

  const skills = (b.skills ?? []).map((s) => ref<BuildSkill>(s));
  const starts = new Set<number>([1]);
  for (const s of skills) {
    starts.add(interval(s.level_interval)[0]);
    for (const sup of s.support_skills ?? []) starts.add(interval(ref(sup).level_interval)[0]);
  }
  const levels = [...starts].sort((a, b) => a - b);
  let stages: Stage[] = levels.map((lv, i) => {
    const end = levels[i + 1] != null ? levels[i + 1] - 1 : null;
    const groups: PlanGroup[] = skills
      .filter((s) => within(s.level_interval, lv))
      .map((s, gi) => ({
        main: plan(s.id),
        supports: (s.support_skills ?? []).map((x) => ref(x)).filter((x) => within(x.level_interval, lv)).map((x) => plan(x.id)),
        isMain: gi === 0,
      }));
    return { title: end ? `Level ${lv}–${end}` : `Level ${lv}+`, fromLevel: lv, groups };
  });
  // Drop stages identical to the one before (a support changing level range
  // inside an unchanged setup still splits; that's fine).
  stages = stages.filter((s, i) => i === 0 || JSON.stringify(s.groups) !== JSON.stringify(stages[i - 1].groups));
  if (stages.length === 1 && levels.length === 1) stages[0].title = "Final build";

  const byString = new Map<string, number>();
  for (const [id, n] of Object.entries(tree.nodes)) if (n.s) byString.set(n.s, Number(id));
  const targets: TreeTarget[] = [];
  for (const p of (b.passives ?? []).map((x) => ref<BuildPassive>(x))) {
    const id = byString.get(p.id);
    if (id == null) continue;
    const [from, to] = interval(p.level_interval);
    targets.push({ id, from: p.level_interval != null ? from : undefined, to: to === Infinity ? undefined : to, weaponSet: p.weapon_set });
  }

  return {
    class: classOf(tree, b.ascendancy) ?? "",
    ascendancy: b.ascendancy ?? null,
    buildLevel: 100,
    stages,
    tree: targets,
    name: b.name,
  };
}
