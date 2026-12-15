// Build view of the overlay: import a PoB build and show its gems for your level.

import { invoke } from "@tauri-apps/api/core";
import gems from "../data/gems.json";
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
let planner: Planner | null = build ? toPlanner(build, db) : null;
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

export function renderPlanner(s: GameState | null = last) {
  last = s;
  if (!planner) {
    $("build-title").textContent = "No build loaded";
    $("build-stage").textContent = "";
    $("build-groups").replaceChildren();
    $("build-next").textContent = "";
    return;
  }
  const level = s?.level ?? 1;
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
    build = b;
    planner = toPlanner(b, db);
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
