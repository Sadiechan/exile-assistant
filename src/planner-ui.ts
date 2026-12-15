// Build and Tree views of the overlay: load a PoB build or a Build Planner
// file, show its gems for your level and the passive points to take next.

import { invoke } from "@tauri-apps/api/core";
import gems from "../data/gems.json";
import areas from "../data/campaign/areas.json";
import skills from "../data/skills.json";
import treeJson from "../data/tree.json";
import { buildFileToPlanner, parseBuildFile } from "./buildfile";
import { levelingPlan, profileOf, type PlanStep, type Profile, type SkillDb } from "./engine";
import { spiritSkills, stageChecks, type SpiritSkill } from "./stage";
import { renderTree, setTreePlan } from "./tree-ui";
import type { TreeData } from "./tree";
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
const tree = treeJson as unknown as TreeData;
const STORE = "exile-assistant.build";

const $ = (id: string) => document.getElementById(id)!;

/** What was loaded: a PoB build, or the text of a Build Planner file. */
type Source = { kind: "pob"; build: PobBuild } | { kind: "buildfile"; text: string };

let planner: Planner | null = null;
let plan: PlanStep[] = [];
let profile: Profile | null = null;
let spirit: SpiritSkill[] = [];
const actOf = new Map((areas as { id: string; act: number }[]).map((a) => [a.id, a.act]));
let last: GameState | null = null;
setSource(load());

function setSource(src: Source | null) {
  planner = !src ? null : src.kind === "pob" ? toPlanner(src.build, db) : buildFileToPlanner(parseBuildFile(src.text), db, tree);
  profile = planner ? profileOf(planner, db) : null;
  spirit = planner ? spiritSkills(planner, db, skills as SkillDb) : [];
  // Without leveling stages, the engine works out the way to the final build.
  plan = planner && profile && planner.stages.length === 1 ? levelingPlan(profile, db, skills as SkillDb) : [];
  setTreePlan(planner, profile);
}

function load(): Source | null {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const v = JSON.parse(raw);
    // v0.4.0 stored the PoB build itself.
    return v && "skill_sets" in v ? { kind: "pob", build: v as PobBuild } : (v as Source);
  } catch {
    return null;
  }
}

function save(src: Source) {
  setSource(src);
  localStorage.setItem(STORE, JSON.stringify(src));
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

/** The build and main skill the Gear tab weighs items for. */
export function focus(): { profile: Profile | null; skill: string | null; state: GameState | null; act: number | null } {
  const level = last?.level ?? 1;
  const skill = plan.length
    ? currentStep(level)?.rec.mains[0]?.name ?? null
    : planner
      ? planner.stages[stageFor(planner, level)].groups.find((g) => g.isMain)?.main.name ?? null
      : null;
  const act = last?.area_id ? actOf.get(last.area_id) ?? null : null;
  return { profile, skill, state: last, act };
}

function currentStep(level: number): PlanStep | undefined {
  return [...plan].reverse().find((p) => p.fromLevel <= level) ?? plan[0];
}

/** Checks for this point of the campaign: gem level, resists, Spirit, gear. */
function renderChecks(s: GameState | null, level: number, mainSkill: string | null) {
  const act = s?.area_id ? actOf.get(s.area_id) ?? null : null;
  const checks = stageChecks({
    level,
    where: { act, areaLevel: s?.area_level ?? level },
    mainSkill,
    kind: profile?.kind ?? null,
    spirit,
  });
  $("checks").replaceChildren(
    ...checks.map((c) => {
      const li = el("li", c.tone, "");
      li.append(el("span", "k", c.label), c.text);
      return li;
    }),
  );
}

const listeners: (() => void)[] = [];
/** Called after every render, so other views (Gear) can follow the level and build. */
export function onPlannerChange(f: () => void) {
  listeners.push(f);
}

export function renderPlanner(s: GameState | null = last) {
  last = s;
  queueMicrotask(() => listeners.forEach((f) => f()));
  renderTree(s?.level ?? 1);
  if (!planner) {
    $("engine").hidden = true;
    $("final-title").hidden = true;
    $("checks").replaceChildren();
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
  renderChecks(s, level, plan.length ? currentStep(level)?.rec.mains[0]?.name ?? null : stage.groups.find((g) => g.isMain)?.main.name ?? null);
  const next = planner.stages[idx + 1];

  $("build-title").textContent = [planner.name ?? planner.ascendancy ?? planner.class, stage.title].join(" · ");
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

function loaded() {
  ($("build-code") as HTMLTextAreaElement).value = "";
  $("build-error").textContent = "";
  renderPlanner();
}

/** Pasted text: a Build Planner file (JSON) or a PoB code or link. */
async function importBuild(e: Event) {
  e.preventDefault();
  const input = ($("build-code") as HTMLTextAreaElement).value.trim();
  const err = $("build-error");
  err.textContent = "Importing…";
  try {
    if (input.startsWith("{")) {
      parseBuildFile(input); // throws with a readable message
      save({ kind: "buildfile", text: input });
    } else {
      save({ kind: "pob", build: await invoke<PobBuild>("import_build", { input }) });
    }
    loaded();
  } catch (x) {
    err.textContent = x instanceof Error ? x.message : String(x);
  }
}

/** Fills the list of Build Planner files from the game's folder. */
async function refreshFiles() {
  const sel = $("build-files") as HTMLSelectElement;
  let files: { name: string }[] = [];
  try {
    files = await invoke<{ name: string }[]>("list_build_files");
  } catch {
    files = [];
  }
  sel.replaceChildren(
    el("option", null, files.length ? "Build Planner files…" : "No files in Documents/My Games/Path of Exile 2/BuildPlanner"),
    ...files.map((f) => {
      const o = el("option", null, f.name.replace(/\.build$/i, "")) as HTMLOptionElement;
      o.value = f.name;
      return o;
    }),
  );
}

async function loadFile() {
  const name = ($("build-files") as HTMLSelectElement).value;
  if (!name.toLowerCase().endsWith(".build")) return;
  const err = $("build-error");
  try {
    const text = await invoke<string>("read_build_file", { name });
    parseBuildFile(text);
    save({ kind: "buildfile", text });
    loaded();
  } catch (x) {
    err.textContent = x instanceof Error ? x.message : String(x);
  }
}

const VIEWS = ["guide", "build", "tree", "gear"] as const;
type View = (typeof VIEWS)[number];

export function setView(view: View) {
  for (const v of VIEWS) $(`${v}-view`).hidden = v !== view;
  document.querySelectorAll<HTMLElement>("#tabs span").forEach((t) => t.classList.toggle("on", t.dataset.view === view));
  if (view === "build") void refreshFiles();
}

/** Ctrl+Alt+B: Guide, Build, Tree, Gear, and back. */
export function switchView() {
  const cur = VIEWS.findIndex((v) => !$(`${v}-view`).hidden);
  setView(VIEWS[(cur + 1) % VIEWS.length]);
}

export function initPlanner() {
  $("build-import").addEventListener("submit", importBuild);
  $("build-files").addEventListener("change", loadFile);
  document.querySelectorAll<HTMLElement>("#tabs span").forEach((t) =>
    t.addEventListener("click", () => setView(t.dataset.view as View)),
  );
  renderPlanner(null);
}
