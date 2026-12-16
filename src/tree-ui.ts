// Tree view: the passive points to take next for your level, as a list and a mini map.

import treeJson from "../data/tree.json";
import type { Profile } from "./engine";
import { statWeight, templateOf, wantsOf } from "./items";
import type { Planner } from "./planner";
import { keystoneNeed, type KeystoneNeed, type NeedStats } from "./needs";
import {
  forClass,
  orderAscendancy,
  orderPoints,
  pointsAt,
  progressAt,
  levelingAscendancy,
  refundPoint,
  type Leveling,
  startFor,
  type OrderedPoint,
  type TreeData,
  type TreeNode,
  HIDDEN_ASCENDANCY,
} from "./tree";

const fullTree = treeJson as unknown as TreeData;
let tree = fullTree;
const SVG = "http://www.w3.org/2000/svg";
const $ = (id: string) => document.getElementById(id)!;

let order: OrderedPoint[] = [];
let asc: OrderedPoint[] = [];
let targetIds = new Set<number>();
let start: number | null = null;

/** How much a node's stats help the build, using the same weights as the Gear tab. */
function weightFor(profile: Profile | null, skillTags?: string[]): (n: TreeNode) => number {
  if (!profile) return () => 0;
  const w = wantsOf(profile, skillTags);
  return (n) => (n.st ?? []).reduce((s, l) => s + statWeight(templateOf(l).template, [], w), 0) / 3;
}

/** Damage detours while leveling, refunded once the final tree's path is in place. */
const LEVELING: Leveling = { refundLevel: 30, maxDetours: 12, reach: 3 };
const DETOURS_KEY = "exile-assistant.tree-detours";
let refundAt: number | null = null;
let refundLevel: number | null = null;
let detourIds = new Set<number>();

/** Points of the plan you chose not to take: left out of the list and of PoB. */
const SKIPS_KEY = "exile-assistant.tree-skips";
let skipIds = new Set<number>(loadSkips());

function loadSkips(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(SKIPS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "number") : [];
  } catch {
    return [];
  }
}

function setSkip(id: number, on: boolean) {
  if (on) skipIds.add(id);
  else skipIds.delete(id);
  localStorage.setItem(SKIPS_KEY, JSON.stringify([...skipIds]));
  renderTree(lastLevel);
  for (const f of treeListeners) f();
}

/** Your real tree, imported from your PoB: PoB and your stats use it instead of the plan's. */
const MY_TREE_KEY = "exile-assistant.my-tree";
export interface MyTree {
  level: number;
  nodes: number[];
}
let myTree: MyTree | null = loadMyTree();

function loadMyTree(): MyTree | null {
  try {
    const v = JSON.parse(localStorage.getItem(MY_TREE_KEY) ?? "null");
    return v && Array.isArray(v.nodes) ? (v as MyTree) : null;
  } catch {
    return null;
  }
}

/** The tree you really have (null: follow the plan). Skips of the old plan go with it. */
export function setMyTree(t: MyTree | null) {
  myTree = t;
  if (t) localStorage.setItem(MY_TREE_KEY, JSON.stringify(t));
  else localStorage.removeItem(MY_TREE_KEY);
  skipIds = new Set();
  localStorage.removeItem(SKIPS_KEY);
  renderTree(lastLevel);
  for (const f of treeListeners) f();
}

export function getMyTree(): MyTree | null {
  return myTree;
}

const treeListeners: (() => void)[] = [];
/** Called when you skip a point, so PoB can recalculate. */
export function onTreeChange(f: () => void) {
  treeListeners.push(f);
}

/**
 * Keystones that need your character ready first (Chaos Inoculation needs
 * Energy Shield gear): held out of the plan and of PoB until PoB's numbers say
 * you're ready. Your numbers come from the Gear tab's PoB run.
 */
let needStats: NeedStats | null = null;
let needFlatEs = 0;
let heldIds = new Set<number>();

function needsOf(): { id: number; name: string; need: KeystoneNeed }[] {
  const out: { id: number; name: string; need: KeystoneNeed }[] = [];
  for (const p of order) {
    if (p.node.k !== "keystone" || skipIds.has(p.id) || myTree?.nodes.includes(p.id)) continue;
    const need = keystoneNeed(p.node.n, needStats, needFlatEs);
    if (need) out.push({ id: p.id, name: p.node.n, need });
  }
  return out;
}

function updateHeld(): boolean {
  const next = new Set(needsOf().filter((x) => !x.need.met).map((x) => x.id));
  const same = next.size === heldIds.size && [...next].every((id) => heldIds.has(id));
  heldIds = next;
  return !same;
}

/** PoB's numbers for your character and the flat Energy Shield on your gear. */
export function setNeeds(stats: NeedStats | null, flatEs: number) {
  needStats = stats;
  needFlatEs = flatEs;
  if (updateHeld()) {
    renderTree(lastLevel);
    for (const f of treeListeners) f();
  } else renderTree(lastLevel);
}

/** The plan without the points you skipped or that wait for your gear, numbered again. */
function active(): OrderedPoint[] {
  if (!skipIds.size && !heldIds.size) return order;
  return order.filter((p) => !skipIds.has(p.id) && !heldIds.has(p.id)).map((p, i) => ({ ...p, index: i + 1 }));
}

export function detoursOn(): boolean {
  return localStorage.getItem(DETOURS_KEY) !== "off";
}

export function setDetours(on: boolean) {
  localStorage.setItem(DETOURS_KEY, on ? "on" : "off");
}

/**
 * `levelingTags`: tags of the skill you level with (Falling Thunder: lightning,
 * slam...), so damage detours scale that skill rather than the final one.
 */
export function setTreePlan(p: Planner | null, profile: Profile | null, levelingTags?: string[]) {
  order = [];
  asc = [];
  refundAt = null;
  refundLevel = null;
  detourIds = new Set();
  tree = forClass(fullTree, p?.class || null);
  targetIds = new Set(p?.tree.map((t) => t.id) ?? []);
  start = p ? startFor(tree, p.class || null, p.ascendancy, targetIds) : null;
  if (!p || start == null) return;
  // A Build Planner file that gives levels to its nodes already plans the leveling.
  const planned = p.tree.some((t) => t.from != null);
  order = orderPoints(tree, start, p.tree, weightFor(profile, levelingTags), detoursOn() && !planned ? LEVELING : undefined);
  detourIds = new Set(order.filter((o) => o.detour).map((o) => o.id));
  refundAt = refundPoint(tree, start, order, pointsAt(LEVELING.refundLevel - 1));
  if (refundAt != null) {
    let lv = 1;
    while (lv < 100 && pointsAt(lv) < refundAt) lv++;
    refundLevel = lv;
  }
  asc = orderAscendancy(tree, p.tree);
  updateHeld();
}

function el(tag: string, cls: string | null, text: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

const KIND_LABEL: Record<string, string> = { keystone: "Keystone", notable: "Notable", jewel: "Jewel socket", attribute: "Attribute" };

function pointItem(p: OrderedPoint): HTMLElement {
  const li = el("li", `pt ${p.node.k}${p.detour ? " detour" : ""}`, `${p.index}. ${p.node.n}`);
  const skip = el("button", "skip", "skip");
  skip.title = "I'm not taking this point: leave it out of the plan and of the PoB numbers";
  skip.addEventListener("click", (e) => {
    e.stopPropagation();
    setSkip(p.id, true);
  });
  li.append(" ", skip);
  const stat = p.node.st?.[0];
  if (KIND_LABEL[p.node.k] && p.node.k !== "attribute") li.append(el("span", "kind", ` ${KIND_LABEL[p.node.k]}`));
  if (p.detour) li.append(el("span", "kind lev", ` leveling · refund at ${refundLevel}`));
  if (stat && p.node.k !== "attribute") li.append(el("div", "stat", stat));
  li.title = (p.node.st ?? []).join("\n");
  return li;
}

let zoomed = true;

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/**
 * The tree around the next points: every nearby node the game shows (faint),
 * the build's path (gold = taken, blue = next, grey = later), and the next
 * points numbered like the list. Click to see the whole build instead.
 */
function miniMap(have: Set<number>, next: OrderedPoint[]): SVGSVGElement {
  const nextIds = new Set(next.map((p) => p.id));
  const build = [...targetIds, ...detourIds].filter((id) => tree.nodes[id] && !tree.nodes[id].a);
  if (start != null) build.push(start);
  const state = (id: number) =>
    id === start || have.has(id) ? "have" : nextIds.has(id) ? "next" : targetIds.has(id) ? "later" : detourIds.has(id) ? "detour" : "off";

  // Frame: the next points and the node each one attaches to; or the whole build.
  let focus: number[];
  if (zoomed && next.length) {
    // The next three points and where they attach: enough to find them in game.
    focus = next.slice(0, 3).map((p) => p.id);
    const first = tree.nodes[next[0].id];
    const anchor = first.c.find((nb) => have.has(nb) || nb === start);
    if (anchor != null) focus.push(anchor);
  } else {
    focus = build;
  }
  const xs = focus.map((id) => tree.nodes[id].x);
  const ys = focus.map((id) => tree.nodes[id].y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const pad = zoomed && next.length ? 350 : 400;
  // Keep the map's 2:1 shape and a minimum size so a short path isn't over-zoomed.
  let h = Math.max(Math.max(...ys) - Math.min(...ys) + pad * 2, 1100);
  let w = Math.max(Math.max(...xs) - Math.min(...xs) + pad * 2, h * 2);
  h = Math.max(h, w / 2);
  w = h * 2;
  const minX = cx - w / 2;
  const minY = cy - h / 2;
  const inView = (n: TreeNode) => n.x >= minX - 200 && n.x <= minX + w + 200 && n.y >= minY - 200 && n.y <= minY + h + 200;

  const svg = svgEl("svg", { viewBox: `${minX} ${minY} ${w} ${h}`, class: `minimap ${zoomed ? "zoomed" : "whole"}` }) as SVGSVGElement;
  const r = h / 70;
  const shown = zoomed
    ? Object.keys(tree.nodes).map(Number).filter((id) => !tree.nodes[id].a && tree.nodes[id].k !== "ascStart" && inView(tree.nodes[id]))
    : build;
  const set = new Set(shown);

  const lines = svgEl("g", {});
  for (const id of shown) {
    for (const nb of tree.nodes[id].c) {
      if (nb < id || !set.has(nb)) continue;
      const a = tree.nodes[id];
      const b = tree.nodes[nb];
      const s1 = state(id);
      const s2 = state(nb);
      const live = (x: string) => x === "have" || x === "next";
      const planned = (x: number) => targetIds.has(x) || detourIds.has(x) || x === start;
      const cls = s1 === "have" && s2 === "have" ? "have" : live(s1) && live(s2) ? "next" : planned(id) && planned(nb) ? (detourIds.has(id) || detourIds.has(nb) ? "detour" : "later") : "off";
      const width = r * (cls === "off" ? 0.3 : 0.55);
      const center = a.g != null && a.g === b.g && a.r && a.r === b.r ? tree.groups?.[String(a.g)] : undefined;
      if (center) {
        // Same orbit: the game draws the link along the circle.
        const cross = (a.x - center[0]) * (b.y - center[1]) - (a.y - center[1]) * (b.x - center[0]);
        const d = `M ${a.x} ${a.y} A ${a.r} ${a.r} 0 0 ${cross > 0 ? 1 : 0} ${b.x} ${b.y}`;
        lines.append(svgEl("path", { d, class: cls, fill: "none", "stroke-width": width }));
      } else {
        lines.append(svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: cls, "stroke-width": width }));
      }
    }
  }
  svg.append(lines);

  const order = (id: number) => ["off", "detour", "later", "have", "next"].indexOf(state(id));
  for (const id of [...shown].sort((x, y) => order(x) - order(y))) {
    const n = tree.nodes[id];
    const big = n.k === "notable" || n.k === "keystone" || n.k === "jewel" || n.k === "start";
    const c = svgEl("circle", { cx: n.x, cy: n.y, r: (big ? 1.8 : 1) * r * (n.k === "keystone" ? 1.3 : 1), class: `${state(id)} ${n.k}` });
    const t = svgEl("title", {});
    t.textContent = n.n;
    c.append(t);
    svg.append(c);
  }

  // Numbers on the next points, matching the list; names on the notables ahead.
  if (zoomed) {
    for (const p of next) {
      const n = tree.nodes[p.id];
      const big = n.k !== "attribute" && n.k !== "small";
      const num = svgEl("text", { x: n.x, y: n.y - r * (big ? 2.4 : 1.6), class: "num", "font-size": r * 3 });
      num.textContent = String(p.index);
      svg.append(num);
      if (big) {
        const label = svgEl("text", { x: n.x, y: n.y + r * 5, class: "label", "font-size": r * 2.6 });
        label.textContent = n.n;
        svg.append(label);
      }
    }
  }
  svg.addEventListener("click", () => {
    zoomed = !zoomed;
    renderTree(lastLevel);
  });
  const hint = svgEl("title", {});
  hint.textContent = zoomed ? "Click to see the whole build" : "Click to zoom in on the next points";
  svg.prepend(hint);
  return svg;
}

let lastLevel = 1;

/** Stat lines of the main-tree points you should have at this level. */
export function allocatedStats(level: number): string[] {
  if (myTree) return myTree.nodes.flatMap((id) => tree.nodes[id]?.st ?? []);
  if (!order.length) return [];
  return progressAt(active(), level, 5, refundAt).allocated.flatMap((p) => p.node.st ?? []);
}

/**
 * Ascendancy points by character level: two per trial. An estimate, from when
 * guides do each trial (Act 2, Act 3, late campaign, early maps).
 */
export function ascendancyPointsAt(level: number): number {
  return ascPointsSet() ?? autoAscPoints(level);
}

function autoAscPoints(level: number): number {
  return 2 * [22, 35, 50, 65].filter((l) => level >= l).length;
}

/** Ascendancy points you told the overlay you have (trials done early, or bought), or null to estimate. */
const ASC_KEY = "exile-assistant.asc-points";
function ascPointsSet(): number | null {
  const v = localStorage.getItem(ASC_KEY);
  return v == null || v === "auto" ? null : Number(v);
}

/** Purple Flames of Chayula you usually carry (Waking Dream): PoB counts their Chaos damage. */
const FLAMES_KEY = "exile-assistant.purple-flames";
export function purpleFlames(): number {
  return Number(localStorage.getItem(FLAMES_KEY) ?? 5);
}

function select(title: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
  const sel = document.createElement("select");
  sel.className = "mini";
  sel.title = title;
  for (const [v, label] of options) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = label;
    sel.append(o);
  }
  sel.value = value;
  sel.addEventListener("change", () => {
    onChange(sel.value);
    renderTree(lastLevel);
    for (const f of treeListeners) f();
  });
  return sel;
}

/** The Ascendancy line: its notables in order, how many points you have, and Chayula's flames. */
function ascLine(level: number): (string | HTMLElement)[] {
  const { order: ascOrder, hidden } = ascAt(level);
  const notables = ascOrder.filter((p) => p.node.k === "notable").map((p) => (p.id === LUCID_DREAMING ? `${p.node.n} (Choice of Power)` : p.node.n));
  if (!notables.length && !hidden.length) return [];
  const pts = ascendancyPointsAt(level);
  const parts: (string | HTMLElement)[] = [`Ascendancy: ${notables.join(" → ")}`];
  for (const h of hidden) {
    const span = el("span", "later", ` · ${h} later`);
    span.title = HIDDEN_ASCENDANCY[h];
    parts.push(span);
  }
  parts.push(" · ");
  const counts: [string, string][] = [0, 2, 4, 6, 8].map((n) => [String(n), String(n)]);
  parts.push(
    select(
      "Ascendancy points you have. Auto counts 2 per trial at the usual levels (22, 35, 50, 65).",
      [["auto", `auto (${autoAscPoints(level)})`], ...counts],
      ascPointsSet() == null ? "auto" : String(pts),
      (v) => localStorage.setItem(ASC_KEY, v),
    ),
    " points",
  );
  if (ascOrder.slice(0, pts).some((p) => p.node.n === "Waking Dream")) {
    parts.push(
      " · ",
      select(
        "Purple Flames of Chayula you usually have on you (Waking Dream). Each one adds Chaos damage in PoB's numbers.",
        [0, 3, 5, 10].map((n) => [String(n), String(n)]),
        String(purpleFlames()),
        (v) => localStorage.setItem(FLAMES_KEY, v),
      ),
      " purple flames",
    );
  }
  return parts;
}


/** Node ids you should have allocated at this level (main tree and Ascendancy), for PoB. */
export function allocatedIds(level: number): number[] {
  if (myTree) return myTree.nodes;
  if (!order.length) return [];
  const main = progressAt(active(), level, 5, refundAt).allocated.map((p) => p.id);
  const ascStart = [...targetIds].find((id) => tree.nodes[id]?.k === "ascStart");
  const ascPts = ascAt(level).order.slice(0, ascendancyPointsAt(level)).map((p) => p.id);
  return [...main, ...(ascPts.length && ascStart != null ? [ascStart] : []), ...ascPts];
}

/** Hidden notables (Archon of Chayula) open with an endgame quest: maps, so level 65 here. */
function ascAt(level: number) {
  const ascStart = [...targetIds].find((id) => tree.nodes[id]?.k === "ascStart") ?? null;
  return levelingAscendancy(asc, level >= 65, ascStart);
}

/**
 * Choices on allocated nodes, for PoB: Lucid Dreaming makes every Flame of
 * Chayula purple (Choice of Power), the damage one.
 */
export function ascVariants(level: number): Record<string, number> {
  const ids = new Set(allocatedIds(level));
  return ids.has(LUCID_DREAMING) ? { [LUCID_DREAMING]: LUCID_POWER } : {};
}
const LUCID_DREAMING = 52395;
const LUCID_POWER = 664;

export function renderTree(level: number) {
  lastLevel = level;
  const list = $("tree-next");
  if (!order.length) {
    $("tree-title").textContent = targetIds.size ? "Could not place this tree" : "No build loaded";
    $("tree-summary").textContent = targetIds.size ? "The build's passive nodes don't connect to a class start." : "Load a build in the Build tab.";
    list.replaceChildren();
    $("tree-asc").textContent = "";
    $("tree-map").replaceChildren();
    return;
  }
  const pr = progressAt(active(), level, 5, refundAt);
  const total = active().length - detourIds.size;
  $("tree-title").textContent = `Passive tree · level ${level}`;
  const goal = pr.next[0] ? tree.nodes[pr.next[0].goal] : null;
  const refunded = refundAt != null && pr.points >= refundAt;
  let note = "";
  if (detourIds.size && refundLevel != null) {
    note = refunded
      ? level < refundLevel + 5
        ? ` Refund the ${detourIds.size} leveling nodes now: your final path is in place.`
        : ""
      : ` Includes ${detourIds.size} damage nodes for leveling (purple): refund them at level ${refundLevel}.`;
  }
  $("tree-summary").textContent =
    (pr.done
      ? `All ${total} points of the build are placed.`
      : `${pr.points} points by now.` + (goal ? ` Heading for ${goal.n}.` : "")) + note;
  const sum = $("tree-summary");
  if (skipIds.size) {
    const undo = el("button", "skip", `undo ${skipIds.size} skipped`);
    undo.title = [...skipIds].map((id) => tree.nodes[id]?.n ?? id).join(", ");
    undo.addEventListener("click", () => {
      skipIds = new Set();
      setSkip(-1, false);
    });
    sum.append(" ", undo);
  }
  const waits = needsOf().filter((x) => !x.need.met);
  list.replaceChildren(
    ...pr.next.map(pointItem),
    ...waits.map((x) => {
      const li = el("li", "pt keystone held", `Hold ${x.name}`);
      li.append(el("span", "kind", " Keystone · not yet"), el("div", "stat", x.need.text));
      li.title = (tree.nodes[x.id]?.st ?? []).join("\n");
      return li;
    }),
  );
  $("tree-asc").replaceChildren(...ascLine(level));
  $("tree-map").replaceChildren(miniMap(new Set(pr.allocated.map((p) => p.id)), pr.next));
}
