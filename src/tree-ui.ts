// Tree view: the passive points to take next for your level, as a list and a mini map.

import treeJson from "../data/tree.json";
import type { Profile } from "./engine";
import type { Planner } from "./planner";
import {
  orderAscendancy,
  orderPoints,
  progressAt,
  startFor,
  type OrderedPoint,
  type TreeData,
  type TreeNode,
} from "./tree";

const tree = treeJson as unknown as TreeData;
const SVG = "http://www.w3.org/2000/svg";
const $ = (id: string) => document.getElementById(id)!;

let order: OrderedPoint[] = [];
let asc: OrderedPoint[] = [];
let targetIds = new Set<number>();
let start: number | null = null;

/** Words in node stats that match the build: damage types, weapon, attack or spell. */
function weightFor(profile: Profile | null): (n: TreeNode) => number {
  if (!profile) return () => 0;
  const words = [...profile.damage.keys(), profile.kind, ...profile.weapons.map((w) => w.replace(/^(One|Two) Hand /, ""))]
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  return (n) => {
    const text = (n.st ?? []).join(" ").toLowerCase();
    return words.some((w) => text.includes(w)) ? 1 : 0;
  };
}

export function setTreePlan(p: Planner | null, profile: Profile | null) {
  order = [];
  asc = [];
  targetIds = new Set(p?.tree.map((t) => t.id) ?? []);
  start = p ? startFor(tree, p.class || null, p.ascendancy, targetIds) : null;
  if (!p || start == null) return;
  order = orderPoints(tree, start, p.tree, weightFor(profile));
  asc = orderAscendancy(tree, p.tree);
}

function el(tag: string, cls: string | null, text: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

const KIND_LABEL: Record<string, string> = { keystone: "Keystone", notable: "Notable", jewel: "Jewel socket", attribute: "Attribute" };

function pointItem(p: OrderedPoint): HTMLElement {
  const li = el("li", `pt ${p.node.k}`, `${p.index}. ${p.node.n}`);
  const stat = p.node.st?.[0];
  if (KIND_LABEL[p.node.k] && p.node.k !== "attribute") li.append(el("span", "kind", ` ${KIND_LABEL[p.node.k]}`));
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
  const build = [...targetIds].filter((id) => tree.nodes[id] && !tree.nodes[id].a);
  if (start != null) build.push(start);
  const state = (id: number) =>
    id === start || have.has(id) ? "have" : nextIds.has(id) ? "next" : targetIds.has(id) ? "later" : "off";

  // Frame: the next points and the node each one attaches to; or the whole build.
  let focus: number[];
  if (zoomed && next.length) {
    focus = next.map((p) => p.id);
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
      const cls = s1 === "have" && s2 === "have" ? "have" : s1 !== "later" && s1 !== "off" && s2 !== "later" && s2 !== "off" ? "next" : targetIds.has(id) && targetIds.has(nb) ? "later" : "off";
      lines.append(svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: cls, "stroke-width": r * (cls === "off" ? 0.3 : 0.55) }));
    }
  }
  svg.append(lines);

  const order = (id: number) => ["off", "later", "have", "next"].indexOf(state(id));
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
  if (!order.length) return [];
  return progressAt(order, level).allocated.flatMap((p) => p.node.st ?? []);
}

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
  const pr = progressAt(order, level);
  $("tree-title").textContent = `Passive tree · level ${level}`;
  const goal = pr.next[0] ? tree.nodes[pr.next[0].goal] : null;
  $("tree-summary").textContent = pr.done
    ? `All ${order.length} points of the build are placed.`
    : `${pr.points} points by now (${pr.allocated.length} of ${order.length}).` + (goal ? ` Heading for ${goal.n}.` : "");
  list.replaceChildren(...pr.next.map(pointItem));
  const ascNotables = asc.filter((p) => p.node.k === "notable").map((p) => p.node.n);
  $("tree-asc").textContent = ascNotables.length ? `Ascendancy: ${ascNotables.join(" → ")}` : "";
  $("tree-map").replaceChildren(miniMap(new Set(pr.allocated.map((p) => p.id)), pr.next));
}
