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

/** Target nodes as dots, links between them, with what you have, what's next and the rest. */
function miniMap(have: Set<number>, next: Set<number>): SVGSVGElement {
  const ids = [...targetIds].filter((id) => tree.nodes[id] && !tree.nodes[id].a);
  if (start != null) ids.push(start);
  const xs = ids.map((id) => tree.nodes[id].x);
  const ys = ids.map((id) => tree.nodes[id].y);
  const pad = 400;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - minX + pad;
  const h = Math.max(...ys) - minY + pad;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `${minX} ${minY} ${w} ${h}`);
  svg.setAttribute("class", "minimap");
  const r = Math.max(w, h) / 120;
  const set = new Set(ids);
  const state = (id: number) => (id === start || have.has(id) ? "have" : next.has(id) ? "next" : "later");
  for (const id of ids) {
    for (const nb of tree.nodes[id].c) {
      if (nb < id || !set.has(nb)) continue;
      const a = tree.nodes[id];
      const b = tree.nodes[nb];
      const line = document.createElementNS(SVG, "line");
      line.setAttribute("x1", String(a.x));
      line.setAttribute("y1", String(a.y));
      line.setAttribute("x2", String(b.x));
      line.setAttribute("y2", String(b.y));
      const s1 = state(id);
      const s2 = state(nb);
      line.setAttribute("class", s1 === "have" && s2 === "have" ? "have" : s1 !== "later" && s2 !== "later" ? "next" : "later");
      line.setAttribute("stroke-width", String(r * 0.5));
      svg.append(line);
    }
  }
  for (const id of ids) {
    const n = tree.nodes[id];
    const big = n.k === "notable" || n.k === "keystone" || n.k === "jewel" || n.k === "start";
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("cx", String(n.x));
    c.setAttribute("cy", String(n.y));
    c.setAttribute("r", String(big ? r * 1.8 : r));
    c.setAttribute("class", `${state(id)} ${n.k}`);
    const t = document.createElementNS(SVG, "title");
    t.textContent = n.n;
    c.append(t);
    svg.append(c);
  }
  return svg;
}

export function renderTree(level: number) {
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
  $("tree-map").replaceChildren(miniMap(new Set(pr.allocated.map((p) => p.id)), new Set(pr.next.map((p) => p.id))));
}
