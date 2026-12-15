import { describe, expect, it } from "vitest";
import act1 from "../data/campaign/act1.json";
import act2 from "../data/campaign/act2.json";
import act3 from "../data/campaign/act3.json";
import act4 from "../data/campaign/act4.json";
import act5 from "../data/campaign/act5.json";
import act6 from "../data/campaign/act6.json";
import areas from "../data/campaign/areas.json";
import { levelAdvice, locate, nextStep, stepIndexFor, type ActGuide } from "./guide";

const all = [act1, act2, act3, act4, act5, act6] as ActGuide[];

const guide = act1 as ActGuide;

describe("levelAdvice", () => {
  it("marca bajo por debajo del área", () => {
    expect(levelAdvice(5, 7).verdict).toBe("under");
  });
  it("acepta área a +2", () => {
    expect(levelAdvice(9, 7).verdict).toBe("ok");
  });
  it("marca sobrado a más de +3", () => {
    expect(levelAdvice(11, 7).verdict).toBe("over");
  });
  it("pide +1 antes del jefe final", () => {
    expect(levelAdvice(15, 15, true).verdict).toBe("under");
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
  it("todas las áreas con id de la guía existen en areas.json", () => {
    // La ciudad del endgame no está en areas.json (no pertenece a un acto).
    const ids = new Set([...(areas as { id: string }[]).map((a) => a.id), "G_Endgame_Town"]);
    for (const g of all)
      for (const s of g.steps)
        for (const id of [s.area, ...(s.alt_areas ?? [])].filter(Boolean)) expect(ids.has(id!), `${g.act}: ${id}`).toBe(true);
  });
  it("ningún id se repite entre pasos", () => {
    const seen = new Set<string>();
    for (const g of all)
      for (const s of g.steps)
        for (const id of [s.area, ...(s.alt_areas ?? [])].filter(Boolean)) {
          expect(seen.has(id!), id).toBe(false);
          seen.add(id!);
        }
  });
  it("cada acto termina en su jefe final o en la ciudad del endgame", () => {
    for (const g of all) {
      const last = g.steps.at(-1)!;
      expect(last.boss || last.area === "G_Endgame_Town", `act ${g.act}`).toBeTruthy();
    }
  });
});

describe("locate", () => {
  it("prefiere el id interno", () => {
    const r = locate(all, { area_id: "G2_4_1", area_name: "Clearfell" });
    expect(r?.guide.act).toBe(2);
    expect(r?.step.title).toBe("Keth");
  });
  it("usa ids alternativos", () => {
    expect(locate(all, { area_id: "G4_11_1b", area_name: null })?.step.title).toBe("Ngakanu");
  });
  it("cae al nombre de la zona si el id no está en la guía", () => {
    const r = locate(all, { area_id: "G5_7", area_name: "Blighted Crypt" });
    expect(r?.guide.act).toBe(5);
    expect(r?.step.rewards?.[0].text).toContain("+40 Spirit");
  });
  it("devuelve null para zonas desconocidas", () => {
    expect(locate(all, { area_id: "MapX", area_name: "Some Map" })).toBeNull();
  });
});
