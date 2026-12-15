// Passive tree: which points to take, in what order, for your level.
// Pure logic: no Tauri or DOM.

import questPoints from "../data/planner/quest-points.json";

export type NodeKind = "start" | "ascStart" | "keystone" | "notable" | "jewel" | "attribute" | "small";

/** One node of data/tree.json (keys kept short to keep the file small). */
export interface TreeNode {
  n: string;
  k: NodeKind;
  x: number;
  y: number;
  c: number[];
  s?: string;
  st?: string[];
  a?: string;
}

export interface TreeData {
  classStarts: Record<string, number>;
  classes: Record<string, string[]>;
  nodes: Record<string, TreeNode>;
}

/** A node the build wants, with the levels the planner gives for it (if any). */
export interface TreeTarget {
  id: number;
  from?: number;
  to?: number;
  weaponSet?: number;
}

export interface OrderedPoint {
  id: number;
  node: TreeNode;
  /** Point number in the main tree (1 = first point you spend). */
  index: number;
  /** The notable or keystone this point is heading for. */
  goal: number;
}

const VALUE: Partial<Record<NodeKind, number>> = { keystone: 3, notable: 2, jewel: 1.5 };

/** Main-tree points you have at a level: one per level after 1, plus quest rewards. */
export function pointsAt(level: number): number {
  const quests = questPoints.rewards.filter((r) => r.areaLevel <= level).reduce((s, r) => s + r.points, 0);
  return Math.max(0, level - 1) + quests;
}

/** Class start for a build: by class name, else the start touching the target nodes. */
export function startFor(tree: TreeData, className: string | null, ascendancy: string | null, targets: Set<number>): number | null {
  const byClass = className ? tree.classStarts[className] : undefined;
  if (byClass != null) return byClass;
  if (ascendancy) {
    for (const [cls, ascs] of Object.entries(tree.classes)) {
      if (ascs.includes(ascendancy) && tree.classStarts[cls] != null) return tree.classStarts[cls];
    }
  }
  for (const id of new Set(Object.values(tree.classStarts))) {
    if (tree.nodes[id]?.c.some((n) => targets.has(n))) return id;
  }
  return null;
}

/** Shortest paths inside `allowed`, from every node in `from`. */
function bfs(tree: TreeData, from: Set<number>, allowed: Set<number>): Map<number, number> {
  const prev = new Map<number, number>();
  const seen = new Set(from);
  const queue = [...from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of tree.nodes[cur]?.c ?? []) {
      if (seen.has(nb) || !allowed.has(nb)) continue;
      seen.add(nb);
      prev.set(nb, cur);
      queue.push(nb);
    }
  }
  return prev;
}

function pathTo(prev: Map<number, number>, from: Set<number>, goal: number): number[] {
  const path: number[] = [];
  let cur: number | undefined = goal;
  while (cur != null && !from.has(cur)) {
    path.push(cur);
    cur = prev.get(cur);
  }
  return cur == null ? [] : path.reverse();
}

/**
 * Orders the main-tree targets into the sequence you'd allocate them.
 * Targets with a planner level go first by that level; the rest are taken by
 * best value per point: the cheapest path to a keystone, notable or jewel
 * socket, with `weight` adding to a node's value (e.g. stats that fit the build).
 */
export function orderPoints(
  tree: TreeData,
  start: number,
  targets: TreeTarget[],
  weight: (node: TreeNode) => number = () => 0,
): OrderedPoint[] {
  const main = targets.filter((t) => tree.nodes[t.id] && !tree.nodes[t.id].a && tree.nodes[t.id].k !== "start");
  const allowed = new Set(main.map((t) => t.id));
  const level = new Map(main.filter((t) => t.from != null).map((t) => [t.id, t.from!]));
  const have = new Set([start]);
  allowed.add(start);
  const out: OrderedPoint[] = [];
  const add = (path: number[], goal: number) => {
    for (const id of path) {
      if (have.has(id)) continue;
      have.add(id);
      out.push({ id, node: tree.nodes[id], index: out.length + 1, goal });
    }
  };

  while (have.size < allowed.size) {
    const prev = bfs(tree, have, allowed);
    let best: { goal: number; path: number[]; score: number } | null = null;
    for (const id of allowed) {
      if (have.has(id) || !prev.has(id)) continue;
      const node = tree.nodes[id];
      const value = (VALUE[node.k] ?? 0) + weight(node);
      const path = pathTo(prev, have, id);
      // Planner levels come first; then value per point spent.
      const lv = level.get(id);
      const score = (lv != null ? 1000 - lv : 0) + (value > 0 ? value / path.length : -path.length / 100);
      if (!best || score > best.score) best = { goal: id, path, score };
    }
    if (!best) break; // the rest isn't connected to what you have
    add(best.path, best.goal);
  }
  return out;
}

/** Ascendancy points in order: a path from the ascendancy start to each notable, nearest first. */
export function orderAscendancy(tree: TreeData, targets: TreeTarget[]): OrderedPoint[] {
  const asc = targets.filter((t) => tree.nodes[t.id]?.a);
  const allowed = new Set(asc.map((t) => t.id));
  const start = asc.find((t) => tree.nodes[t.id].k === "ascStart")?.id;
  if (start == null) return [];
  const have = new Set([start]);
  const out: OrderedPoint[] = [];
  while (have.size < allowed.size) {
    const prev = bfs(tree, have, allowed);
    let best: number[] | null = null;
    let goal = -1;
    for (const id of allowed) {
      if (have.has(id) || !prev.has(id) || tree.nodes[id].k !== "notable") continue;
      const p = pathTo(prev, have, id);
      if (!best || p.length < best.length) {
        best = p;
        goal = id;
      }
    }
    if (!best) {
      // Only small nodes left (or nothing reachable): take whatever is next.
      const rest = [...allowed].find((id) => !have.has(id) && prev.has(id));
      if (rest == null) break;
      best = pathTo(prev, have, rest);
      goal = rest;
    }
    for (const id of best) {
      have.add(id);
      out.push({ id, node: tree.nodes[id], index: out.length + 1, goal });
    }
  }
  return out;
}

/** What the overlay shows for a level: points you should have, and the next ones. */
export function progressAt(order: OrderedPoint[], level: number, next = 5) {
  const have = Math.min(pointsAt(level), order.length);
  return {
    points: pointsAt(level),
    allocated: order.slice(0, have),
    next: order.slice(have, have + next),
    done: have >= order.length,
  };
}
