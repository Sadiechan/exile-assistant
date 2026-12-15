import { describe, expect, it } from "vitest";
import treeJson from "../data/tree.json";
import teyo from "./fixtures/teyo_build.json";
import { treeTargets, type PobBuild } from "./planner";
import gems from "../data/gems.json";
import { profileOf } from "./engine";
import { statWeight, templateOf, wantsOf } from "./items";
import { toPlanner, type GemDb } from "./planner";
import { forClass, levelingAscendancy, orderAscendancy, orderPoints, pointsAt, progressAt, refundPoint, startFor, type TreeData, type TreeNode } from "./tree";

const tree = treeJson as unknown as TreeData;
const targets = treeTargets(teyo as PobBuild);
const ids = new Set(targets.map((t) => t.id));

describe("points", () => {
  it("counts levels and quest rewards", () => {
    expect(pointsAt(1)).toBe(0);
    expect(pointsAt(9)).toBe(8);
    expect(pointsAt(10)).toBe(11);
    expect(pointsAt(100)).toBe(99 + 24);
  });
});

describe("tree order", () => {
  const start = startFor(tree, "Monk", "Acolyte of Chayula", ids)!;
  const order = orderPoints(tree, start, targets);

  it("starts at the class start", () => {
    expect(start).toBe(tree.classStarts.Monk);
    expect(startFor(tree, null, "Acolyte of Chayula", ids)).toBe(start);
  });

  it("only takes points of the build, each connected to what you have", () => {
    const have = new Set([start]);
    for (const p of order) {
      expect(ids.has(p.id)).toBe(true);
      expect(tree.nodes[p.id].c.some((nb) => have.has(nb))).toBe(true);
      have.add(p.id);
    }
    expect(new Set(order.map((p) => p.id)).size).toBe(order.length);
    expect(order.length).toBeGreaterThan(120);
  });

  it("gives the next points for a level", () => {
    const pr = progressAt(order, 20);
    expect(pr.points).toBe(pointsAt(20));
    expect(pr.allocated).toHaveLength(pr.points);
    expect(pr.next).toHaveLength(5);
    expect(pr.done).toBe(false);
    // Weapon set nodes can push a build past 123 points, so only check the cap.
    expect(progressAt(order, 100).allocated).toHaveLength(Math.min(123, order.length));
  });

  it("orders the ascendancy from its start", () => {
    const asc = orderAscendancy(tree, targets);
    expect(asc.length).toBeGreaterThan(0);
    expect(asc.every((p) => tree.nodes[p.id].a === "Acolyte of Chayula")).toBe(true);
  });

  it("takes planner levels first", () => {
    // Ask for the farthest notable at level 2: it must come before the rest.
    const far = order.filter((p) => p.node.k === "notable").at(-1)!;
    const forced = orderPoints(tree, start, targets.map((t) => (t.id === far.id ? { ...t, from: 2 } : t)));
    const at = forced.findIndex((p) => p.id === far.id);
    expect(forced[at].goal).toBe(far.id);
    expect(forced.slice(0, at + 1).every((p) => p.goal === far.id)).toBe(true);
  });
});

describe("leveling detours", () => {
  const start = startFor(tree, "Monk", null, ids)!;
  const w = wantsOf(profileOf(toPlanner(teyo as PobBuild, gems as GemDb), gems as GemDb));
  const weight = (n: TreeNode) => (n.st ?? []).reduce((s, l) => s + statWeight(templateOf(l).template, [], w), 0) / 3;
  const order = orderPoints(tree, start, targets, weight, { refundLevel: 30, maxDetours: 12, reach: 3 });
  const refundAt = refundPoint(tree, start, order, pointsAt(29))!;

  it("takes damage nodes near the start first", () => {
    expect(order[0].detour).toBe(true);
    expect(order[0].node.st?.join(" ")).toMatch(/Attack Damage/);
    expect(order.filter((p) => p.detour).length).toBeLessThanOrEqual(12);
    expect(order.filter((p) => !p.detour).every((p) => ids.has(p.id))).toBe(true);
  });

  it("refunds them once the final path connects on its own", () => {
    expect(refundAt).toBeGreaterThanOrEqual(pointsAt(29));
    const pts = (lv: number) => progressAt(order, lv, 5, refundAt);
    let lv = 1;
    while (pointsAt(lv) < refundAt) lv++;
    expect(pts(lv - 1).allocated.some((p) => p.detour)).toBe(true);
    const after = pts(lv).allocated;
    expect(after.some((p) => p.detour)).toBe(false);
    // Everything kept still connects to the start.
    const have = new Set([start]);
    const kept = new Set(after.map((p) => p.id));
    let grew = true;
    while (grew) {
      grew = false;
      for (const id of kept) if (!have.has(id) && tree.nodes[id].c.some((n) => have.has(n))) (have.add(id), (grew = true));
    }
    expect(have.size - 1).toBe(kept.size);
  });
});

describe("class options", () => {
  it("shows a switchable node under the class's own name", () => {
    expect(tree.nodes["48198"].n).toBe("Step Like Mist");
    expect(forClass(tree, "Shadow").nodes["48198"].n).toBe("Shadewalk");
    expect(forClass(tree, "Monk").nodes["48198"].n).toBe("Step Like Mist");
  });
});

describe("Ascendancy while leveling", () => {
  const tree = treeJson as unknown as TreeData;
  const asc = orderAscendancy(tree, targets);
  const start = targets.find((t) => tree.nodes[t.id]?.k === "ascStart")!.id;
  const notables = (o: { node: TreeNode }[]) => o.filter((p) => p.node.k === "notable").map((p) => p.node.n);

  it("takes Waking Dream first and leaves Archon of Chayula for its endgame quest", () => {
    const { order, hidden } = levelingAscendancy(asc, false, start);
    expect(notables(order)[0]).toBe("Waking Dream");
    expect(notables(order)).not.toContain("Archon of Chayula");
    expect(hidden).toEqual(["Archon of Chayula"]);
    // Every point touches the start or an earlier point.
    const have = new Set([start]);
    for (const p of order) {
      expect(p.node.c.some((c) => have.has(c))).toBe(true);
      have.add(p.id);
    }
  });

  it("adds Archon once it can be unlocked", () => {
    expect(notables(levelingAscendancy(asc, true, start).order)).toContain("Archon of Chayula");
  });
});
