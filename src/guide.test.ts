import { describe, expect, it } from "vitest";
import act1 from "../data/campaign/act1.json";
import { levelAdvice, nextStep, stepIndexFor, type ActGuide } from "./guide";

const guide = act1 as ActGuide;

describe("levelAdvice", () => {
  it("marca bajo por debajo del área", () => {
    expect(levelAdvice(5, 7).verdict).toBe("bajo");
  });
  it("acepta área a +2", () => {
    expect(levelAdvice(9, 7).verdict).toBe("ok");
  });
  it("marca sobrado a más de +3", () => {
    expect(levelAdvice(11, 7).verdict).toBe("sobrado");
  });
  it("pide +1 antes del jefe final", () => {
    expect(levelAdvice(15, 15, true).verdict).toBe("bajo");
    expect(levelAdvice(16, 15, true).verdict).toBe("ok");
  });
});

describe("pasos", () => {
  it("encuentra el paso de la zona", () => {
    expect(guide.steps[stepIndexFor(guide, "G1_8")].title).toBe("Mausoleum of the Praetor");
    expect(stepIndexFor(guide, "G9_9")).toBe(-1);
  });
  it("salta los pasos opcionales al calcular el siguiente", () => {
    const hunting = stepIndexFor(guide, "G1_11");
    expect(nextStep(guide, hunting)?.area).toBe("G1_13_1");
  });
  it("todas las áreas de la guía existen en areas.json", async () => {
    const areas = (await import("../data/campaign/areas.json")).default as { id: string }[];
    const ids = new Set(areas.map((a) => a.id));
    for (const s of guide.steps) expect(ids.has(s.area), s.area).toBe(true);
  });
});
