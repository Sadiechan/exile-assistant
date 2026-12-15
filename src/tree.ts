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
  /** Group id and orbit radius: links on the same orbit are drawn as arcs. */
  g?: number;
  r?: number;
  /** Switchable nodes: another name and stats for some classes. */
  op?: Record<string, { n: string; st: string[] }>;
}

export interface TreeData {
  classStarts: Record<string, number>;
  classes: Record<string, string[]>;
  nodes: Record<string, TreeNode>;
  groups?: Record<string, [number, number]>;
}

/** The tree as a class sees it: switchable nodes take that class's name and stats. */
export function forClass(tree: TreeData, className: string | null): TreeData {
  if (!className) return tree;
  let nodes: Record<string, TreeNode> | null = null;
  for (const [id, n] of Object.entries(tree.nodes)) {
    const o = n.op?.[className];
    if (!o) continue;
    nodes ??= { ...tree.nodes };
    nodes[id] = { ...n, n: o.n, st: o.st };
  }
  return nodes ? { ...tree, nodes } : tree;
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
  /** Not in the final tree: taken for damage while leveling, to refund later. */
  detour?: boolean;
}

/** Leveling detours: damage nodes near your path, taken early and refunded later. */
export interface Leveling {
  /** Character level at which you refund the detours. */
  refundLevel: number;
  /** How many detour points at most. */
  maxDetours: number;
  /** How far from the final tree a detour may be. */
  reach: number;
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

/** Nodes of `within` joined to `start` (start included). */
function component(tree: TreeData, start: number, within: Set<number>): Set<number> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of tree.nodes[cur]?.c ?? []) {
      if (within.has(nb) && !seen.has(nb)) {
        seen.add(nb);
        queue.push(nb);
      }
    }
  }
  return seen;
}

/** Non-ascendancy nodes within `reach` links of the given nodes, not in them. */
function near(tree: TreeData, from: Set<number>, reach: number): Set<number> {
  const out = new Set<number>();
  let frontier = [...from];
  for (let d = 0; d < reach; d++) {
    const next: number[] = [];
    for (const id of frontier) {
      for (const nb of tree.nodes[id]?.c ?? []) {
        const n = tree.nodes[nb];
        if (!n || n.a || n.k === "ascStart" || n.k === "start" || n.k === "keystone" || from.has(nb) || out.has(nb)) continue;
        out.add(nb);
        next.push(nb);
      }
    }
    frontier = next;
  }
  return out;
}

/**
 * Orders the main-tree targets into the sequence you'd allocate them.
 * Targets with a planner level go first by that level; the rest are taken by
 * best value per point: the cheapest path to a keystone, notable or jewel
 * socket, with `weight` adding to a node's value (e.g. stats that fit the build).
 *
 * With `leveling`, the points you have before `refundLevel` may also go to
 * nodes outside the final tree that `weight` rates (damage for your skill),
 * when they're a better use of a point than the final tree's path. Those are
 * marked `detour`; you refund them at `refundLevel` (see `withoutDetours`).
 */
export function orderPoints(
  tree: TreeData,
  start: number,
  targets: TreeTarget[],
  weight: (node: TreeNode) => number = () => 0,
  leveling?: Leveling,
): OrderedPoint[] {
  const main = targets.filter((t) => tree.nodes[t.id] && !tree.nodes[t.id].a && tree.nodes[t.id].k !== "start");
  const allowed = new Set(main.map((t) => t.id));
  const level = new Map(main.filter((t) => t.from != null).map((t) => [t.id, t.from!]));
  const have = new Set([start]);
  allowed.add(start);
  const out: OrderedPoint[] = [];
  const add = (path: number[], goal: number, extra: Set<number>) => {
    for (const id of path) {
      if (have.has(id)) continue;
      have.add(id);
      out.push({ id, node: tree.nodes[id], index: out.length + 1, goal, ...(extra.has(id) ? { detour: true } : {}) });
    }
  };
  const step = (pool: Set<number>, extra: Set<number>, from: Set<number>): boolean => {
    const prev = bfs(tree, from, pool);
    let best: { goal: number; path: number[]; score: number } | null = null;
    for (const id of pool) {
      if (have.has(id) || !prev.has(id)) continue;
      const node = tree.nodes[id];
      const w = weight(node);
      // A detour is only worth heading for if it helps your damage.
      if (extra.has(id) && w < 1) continue;
      const value = (extra.has(id) ? 0 : VALUE[node.k] ?? 0) + w;
      const path = pathTo(prev, from, id);
      // Planner levels come first; then value per point spent.
      const lv = level.get(id);
      const score = (lv != null ? 1000 - lv : 0) + (value > 0 ? value / path.length : -path.length / 100);
      if (!best || score > best.score) best = { goal: id, path, score };
    }
    if (!best) return false;
    add(best.path, best.goal, extra);
    return true;
  };

  if (leveling) {
    const extra = near(tree, allowed, leveling.reach);
    const pool = new Set([...allowed, ...extra]);
    const budget = pointsAt(leveling.refundLevel - 1);
    while (out.length < budget && have.size < pool.size) {
      const before = out.length;
      if (!step(pool, extra, have)) break;
      // Past the detour budget, stop taking new ones.
      if (out.filter((p) => p.detour).length >= leveling.maxDetours) break;
      if (out.length === before) break;
    }
  }
  // The final tree, grown only from final-tree points joined to the start, so
  // refunding the detours never cuts it. Final points you reached through a
  // detour get joined back first.
  const none = new Set<number>();
  for (;;) {
    const joined = component(tree, start, new Set([...have].filter((id) => allowed.has(id))));
    const cut = [...have].filter((id) => allowed.has(id) && !joined.has(id));
    if (cut.length) {
      const prev = bfs(tree, joined, allowed);
      const paths = cut.map((id) => pathTo(prev, joined, id)).filter((p) => p.length);
      if (!paths.length) break;
      const path = paths.reduce((a, b) => (b.length < a.length ? b : a));
      add(path, path[path.length - 1], none);
      continue;
    }
    if (![...allowed].some((id) => !have.has(id))) break;
    if (!step(allowed, none, joined)) break; // the rest isn't connected to what you have
  }
  return out;
}

/**
 * The first point count (from `from` on) at which the final-tree points you
 * have connect to the class start without the detours, so refunding them
 * cuts nothing. Null when there are no detours.
 */
export function refundPoint(tree: TreeData, start: number, order: OrderedPoint[], from: number): number | null {
  if (!order.some((p) => p.detour)) return null;
  for (let k = Math.max(from, 1); k <= order.length; k++) {
    const kept = new Set(order.slice(0, k).filter((p) => !p.detour).map((p) => p.id));
    const reached = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const nb of tree.nodes[cur]?.c ?? []) {
        if (kept.has(nb) && !reached.has(nb)) {
          reached.add(nb);
          queue.push(nb);
        }
      }
    }
    if (reached.size - 1 === kept.size) return k;
  }
  return order.length;
}

/** The order once you've refunded the detours: final-tree points only, renumbered. */
export function withoutDetours(order: OrderedPoint[]): OrderedPoint[] {
  return order.filter((p) => !p.detour).map((p, i) => ({ ...p, index: i + 1 }));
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

/**
 * What the overlay shows for a level: points you should have, and the next ones.
 * With `refundAt` (from refundPoint), once you have that many points the
 * detours are refunded and the order goes on without them.
 */
export function progressAt(order: OrderedPoint[], level: number, next = 5, refundAt: number | null = null) {
  const pts = pointsAt(level);
  if (refundAt != null && pts >= refundAt) order = withoutDetours(order);
  const have = Math.min(pts, order.length);
  return {
    points: pointsAt(level),
    allocated: order.slice(0, have),
    next: order.slice(have, have + next),
    done: have >= order.length,
  };
}

/**
 * Ascendancy notables you can't take while leveling: hidden until a quest
 * (PoE2 1.0). Archon of Chayula opens after the endgame Breach questline.
 */
export const HIDDEN_ASCENDANCY: Record<string, string> = {
  "Archon of Chayula": "hidden until its endgame Breach quest (The Dreamer, Monastery of the Keepers)",
};

/** Notables 1.0 guides take first while leveling, in this order. */
const LEVELING_FIRST = ["Waking Dream", "Lucid Dreaming"];

/**
 * The Ascendancy order for leveling: the notables guides take first come
 * first (each with the small nodes on its way), and hidden ones wait until
 * `unlocked` (endgame).
 */
export function levelingAscendancy(asc: OrderedPoint[], unlocked: boolean, start: number | null): { order: OrderedPoint[]; hidden: string[] } {
  const groups: OrderedPoint[][] = [];
  for (const p of asc) {
    const g = groups[groups.length - 1];
    if (g && g[0].goal === p.goal) g.push(p);
    else groups.push([p]);
  }
  const name = (g: OrderedPoint[]) => g[g.length - 1].node.n;
  const rank = (g: OrderedPoint[]) => {
    const i = LEVELING_FIRST.indexOf(name(g));
    return i < 0 ? LEVELING_FIRST.length : i;
  };
  // A group can only move ahead of groups it doesn't build on: it must touch
  // the Ascendancy's start or a group already placed.
  const sorted = groups.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i);
  const have = new Set<number>(start != null ? [start] : []);
  const out: OrderedPoint[][] = [];
  const pending = sorted.map((x) => x.g);
  const hidden: string[] = [];
  const reachable = (g: OrderedPoint[]) => g[0].node.c.some((c) => have.has(c));
  while (pending.length) {
    const i = pending.findIndex(reachable);
    const g = pending.splice(i < 0 ? 0 : i, 1)[0];
    if (!unlocked && HIDDEN_ASCENDANCY[name(g)]) {
      hidden.push(name(g));
      continue;
    }
    g.forEach((p) => have.add(p.id));
    out.push(g);
  }
  return { order: out.flat().map((p, i) => ({ ...p, index: i + 1 })), hidden };
}
