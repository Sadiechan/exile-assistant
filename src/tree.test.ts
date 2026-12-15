import { describe, expect, it } from "vitest";
import treeJson from "../data/tree.json";
import teyo from "./fixtures/teyo_build.json";
import { treeTargets, type PobBuild } from "./planner";
import { orderAscendancy, orderPoints, pointsAt, progressAt, startFor, type TreeData } from "./tree";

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
