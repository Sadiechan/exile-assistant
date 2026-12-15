// Build view of the overlay: import a PoB build and show its gems for your level.

import { invoke } from "@tauri-apps/api/core";
import gems from "../data/gems.json";
import skills from "../data/skills.json";
import { levelingPlan, profileOf, type PlanStep, type SkillDb } from "./engine";
import type { GameState } from "./guide";
import {
  available,
  stageDiff,
  stageFor,
  toPlanner,
  upcoming,
  type GemDb,
  type PlanGem,
  type Planner,
  type PobBuild,
} from "./planner";

const db = gems as GemDb;
const STORE = "exile-assistant.build";

const $ = (id: string) => document.getElementById(id)!;

let build: PobBuild | null = load();
let planner: Planner | null = null;
let plan: PlanStep[] = [];
setBuild(build);

function setBuild(b: PobBuild | null) {
  build = b;
  planner = b ? toPlanner(b, db) : null;
  // Without leveling stages in the PoB, the engine works out the way there.
  plan = planner && planner.stages.length === 1 ? levelingPlan(profileOf(planner, db), db, skills as SkillDb) : [];
}
let last: GameState | null = null;

function load(): PobBuild | null {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as PobBuild) : null;
  } catch {
    return null;
  }
}

function el(tag: string, cls: string | null, text: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

/** A gem name, dimmed with its unlock level when you can't get it yet. */
function gemEl(gem: PlanGem, level: number, main: boolean): HTMLElement {
  const span = el("span", main ? "skill" : null, gem.name);
  const ok = available(gem, level);
  if (ok === false && gem.unlock.kind === "level") {
    span.classList.add("later");
    span.append(el("span", "when", `(${gem.unlock.level})`));
    span.title = `Obtainable from about level ${gem.unlock.level}`;
  } else if (gem.unlock.kind === "special") {
    span.classList.add("special");
    span.title = "From your ascendancy, a unique item or a lineage gem";
  }
  return span;
}

function line(cls: string | null, ...parts: (string | Node)[]): HTMLElement {
  const p = el("p", cls, "");
  p.append(...parts);
  return p;
}

/** "Use now" box: best main skill and supports for your level, with alternatives. */
function renderEngine(level: number) {
  const box = $("engine");
  box.hidden = plan.length === 0;
  $("final-title").hidden = plan.length === 0;
  if (!plan.length) return;
  let i = 0;
  plan.forEach((step, j) => {
    if (step.fromLevel <= level) i = j;
  });
  const { rec } = plan[i];
  const next = plan[i + 1];
  const best = rec.mains[0];
  const rows: HTMLElement[] = [];
  if (best) {
    rows.push(line(null, el("span", "k", "Use now"), el("span", "best", best.name), " ", el("span", "why", best.reasons.join(", "))));
    const alts = rec.mains.slice(1);
    if (alts.length) rows.push(line(null, el("span", "k", "Or"), alts.map((a) => a.name).join(", ")));
  }
  if (rec.supports.length) {
    rows.push(
      line(
        null,
        el("span", "k", `Supports (${rec.sockets})`),
        ...rec.supports.flatMap((s, n) => {
          const sp = el("span", null, s.name);
          sp.title = s.reasons.join(", ");
          return n ? [", ", sp] : [sp];
        }),
      ),
    );
  }
  if (rec.supportAlts.length) rows.push(line(null, el("span", "k", "Also good"), rec.supportAlts.map((a) => a.name).join(", ")));
  if (next) {
    const now = new Set([rec.mains[0]?.name, ...rec.supports.map((s) => s.name)]);
    const add = [next.rec.mains[0]?.name, ...next.rec.supports.map((s) => s.name)].filter((n) => n && !now.has(n));
    if (add.length) rows.push(line("change", `At ${next.fromLevel}: ${add.join(", ")}`));
  }
  box.replaceChildren(...rows);
}

export function renderPlanner(s: GameState | null = last) {
  last = s;
  if (!planner) {
    $("engine").hidden = true;
    $("final-title").hidden = true;
    $("build-title").textContent = "No build loaded";
    $("build-stage").textContent = "";
    $("build-groups").replaceChildren();
    $("build-next").textContent = "";
    return;
  }
  const level = s?.level ?? 1;
  renderEngine(level);
  const idx = stageFor(planner, level);
  const stage = planner.stages[idx];
  const next = planner.stages[idx + 1];

  $("build-title").textContent = [planner.ascendancy ?? planner.class, stage.title].join(" · ");
  $("build-stage").textContent = next
    ? `Level ${level} · next stage "${next.title}" at level ${next.fromLevel}`
    : `Level ${level} · ${planner.stages.length > 1 ? "last stage" : "single-stage build"}`;

  $("build-groups").replaceChildren(
    ...stage.groups.map((g) => {
      const li = el("li", g.isMain ? "main" : null, "");
      li.append(gemEl(g.main, level, true));
      g.supports.forEach((sup, i) => {
        li.append(document.createTextNode(i === 0 ? " · " : ", "));
        li.append(gemEl(sup, level, false));
      });
      return li;
    }),
  );

  const parts: string[] = [];
  const soon = upcoming(stage, level).slice(0, 3);
  if (soon.length) parts.push("Next unlocks: " + soon.map((u) => `${u.gem.name} (${u.level})`).join(", "));
  if (next) {
    const d = stageDiff(stage, next);
    if (d.add.length) parts.push(`At ${next.fromLevel}: add ${d.add.join(", ")}`);
  }
  $("build-next").textContent = parts.join(". ");
}

async function importBuild(e: Event) {
  e.preventDefault();
  const input = ($("build-code") as HTMLTextAreaElement).value;
  const err = $("build-error");
  err.textContent = "Importing…";
  try {
    const b = await invoke<PobBuild>("import_build", { input });
    setBuild(b);
    localStorage.setItem(STORE, JSON.stringify(b));
    ($("build-code") as HTMLTextAreaElement).value = "";
    err.textContent = "";
    renderPlanner();
  } catch (x) {
    err.textContent = String(x);
  }
}

export function setView(view: "guide" | "build") {
  $("guide-view").hidden = view !== "guide";
  $("build-view").hidden = view !== "build";
  document.querySelectorAll<HTMLElement>("#tabs span").forEach((t) => t.classList.toggle("on", t.dataset.view === view));
}

export function switchView() {
  setView($("build-view").hidden ? "build" : "guide");
}

export function initPlanner() {
  $("build-import").addEventListener("submit", importBuild);
  document.querySelectorAll<HTMLElement>("#tabs span").forEach((t) =>
    t.addEventListener("click", () => setView(t.dataset.view as "guide" | "build")),
  );
  renderPlanner(null);
}
