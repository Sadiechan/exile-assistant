// Build and Tree views of the overlay: load a PoB build or a Build Planner
// file, show its gems for your level and the passive points to take next.

import { invoke } from "@tauri-apps/api/core";
import gems from "../data/gems.json";
import areas from "../data/campaign/areas.json";
import skills from "../data/skills.json";
import treeJson from "../data/tree.json";
import { buildFileToPlanner, parseBuildFile } from "./buildfile";
import { levelingPlan, profileOf, simBase, simOf, socketsAt, type PlanStep, type Profile, type Ratings, type Recommendation, type SkillDb } from "./engine";
import { loadMyGems, pobSkillText } from "./mygems";
import { pobVersion, rateSkills, type SkillRate } from "./pob";
import { maxGemLevel } from "./stage";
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
/** Your own thumbs on how skills feel: they move the recommendation. */
const FEEL_STORE = "exile-assistant.skill-feel";
let ratings: Ratings = loadRatings();
setSource(load());

function setSource(src: Source | null) {
  planner = !src ? null : src.kind === "pob" ? toPlanner(src.build, db) : buildFileToPlanner(parseBuildFile(src.text), db, tree);
  profile = planner ? profileOf(planner, db) : null;
  spirit = planner ? spiritSkills(planner, db, skills as SkillDb) : [];
  // Without leveling stages, the engine works out the way to the final build.
  replan();
  setTreePlan(planner, profile, levelingTags());
}

/** Tags of the skill you clear with while the tree's damage detours are up (until level 30). */
function levelingTags(): string[] | undefined {
  const name = currentStep(15)?.rec.mains[0]?.name;
  return name ? Object.values(db).find((g) => g.name === name && !g.support)?.tags : undefined;
}

function replan() {
  plan = planner && profile && planner.stages.length === 1 ? levelingPlan(profile, db, skills as SkillDb, 65, ratings) : [];
}

function loadRatings(): Ratings {
  try {
    return JSON.parse(localStorage.getItem(FEEL_STORE) ?? "{}") as Ratings;
  } catch {
    return {};
  }
}
function rate(skill: string, v: 1 | -1) {
  if (ratings[skill] === v) delete ratings[skill];
  else ratings[skill] = v;
  localStorage.setItem(FEEL_STORE, JSON.stringify(ratings));
  replan();
  setTreePlan(planner, profile, levelingTags());
  renderPlanner();
}
function thumbs(skill: string): HTMLElement {
  const box = el("span", "thumbs", "");
  for (const [v, label, tip] of [
    [1, "👍", "Feels good: recommend it more"],
    [-1, "👎", "Feels bad: recommend it less"],
  ] as const) {
    const b = el("button", ratings[skill] === v ? "on" : null, label) as HTMLButtonElement;
    b.type = "button";
    b.title = tip;
    b.addEventListener("click", () => rate(skill, v));
    box.append(b);
  }
  return box;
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

/** The reasons worth reading at a glance; the rest go in the tooltip. */
const KEY_REASON = /^(PoB|1\.0|players|you |your final|your build's core|guides use|more Hits)/;
function why(reasons: string[]): HTMLElement {
  const sp = el("span", "why", reasons.filter((r) => KEY_REASON.test(r)).join("; "));
  sp.title = reasons.join("\n");
  return sp;
}

/** Builder view for your level: what to clear and kill bosses with, what sets it up, and why. */
function renderEngine(level: number) {
  const box = $("engine");
  box.hidden = plan.length === 0;
  $("final-title").hidden = plan.length === 0;
  if (!plan.length) return;
  let i = 0;
  plan.forEach((step, j) => {
    if (step.fromLevel <= level) i = j;
  });
  const step = plan[i];
  const { rec } = step;
  const next = plan[i + 1];
  const best = rec.mains[0];
  const rows: HTMLElement[] = [];
  const names = (xs: { name: string; why: string }[]) =>
    xs.flatMap((x, n) => {
      const sp = el("span", null, x.name);
      const why = el("span", "why", ` (${x.why})`);
      return n ? ["; ", sp, why] : [sp, why];
    });
  if (step.swap && best) rows.push(line("swap", `Swap to ${best.name} now: your final skill hits as hard as the leveling ones from here.`));
  if (rec.weapon) {
    const base = simBase(rec.weapon.name, level);
    rows.push(line(null, el("span", "k", "Level with"), el("span", "best", `a ${rec.weapon.name}`), " ", el("span", "why", rec.weapon.why + (base ? `. Any ${base} or better.` : "."))));
  }
  if (rec.core) {
    const c = rec.core;
    const per = c.perHit != null ? `${c.skill} gem level ${c.gemLevel}: ${c.perHit} Decay per Hit` : `${c.skill} gem level ${c.gemLevel}`;
    const head = line("core", el("span", "k", "Core"), el("span", "best", c.name), " ", el("span", "why", `(${per}; PoB doesn't count it)`));
    head.title = c.how;
    rows.push(head);
    rows.push(line("sub", el("span", "k", "Scales with"), c.scales.join("; ")));
    if (c.supports.length) rows.push(line("sub", el("span", "k", `${c.skill} supports`), c.supports.join(", ")));
    rows.push(line("sub", el("span", "k", "Tree"), c.notables.join(", ")));
  }
  if (best) {
    rows.push(line(null, el("span", "k", "Clear with"), el("span", "best", best.name), thumbs(best.name), " ", why(best.reasons)));
  }
  if (rec.supports.length) {
    rows.push(
      line(
        "sub",
        el("span", "k", `Supports (${rec.sockets})`),
        ...rec.supports.flatMap((s, n) => {
          const sp = el("span", null, s.name);
          sp.title = s.reasons.join(", ");
          return n ? [", ", sp] : [sp];
        }),
      ),
    );
  }
  if (rec.boss) {
    rows.push(line(null, el("span", "k", "Bosses"), el("span", "best", rec.boss.name), thumbs(rec.boss.name), " ", el("span", "why", rec.boss.why)));
    if (rec.boss.supports.length) rows.push(line("sub", el("span", "k", "Supports"), rec.boss.supports.join(", ")));
  } else if (rec.supportAlts.length) {
    rows.push(line("sub", el("span", "k", "For bosses or spares"), rec.supportAlts.map((a) => a.name).join(", ")));
  }
  if (rec.setup.length) rows.push(line(null, el("span", "k", "Set up with"), ...names(rec.setup)));
  if (rec.spirit.length) rows.push(line(null, el("span", "k", "Spirit"), ...names(rec.spirit)));
  const alts = rec.mains.slice(1);
  if (alts.length) {
    rows.push(
      line(
        null,
        el("span", "k", "Or"),
        ...alts.flatMap((a, n) => {
          const sp = el("span", null, a.name);
          sp.title = a.reasons.join("; ");
          return n ? [", ", sp, thumbs(a.name)] : [sp, thumbs(a.name)];
        }),
      ),
    );
  }
  if (rec.final && !rec.final.ready) rows.push(line("final", el("span", "k", "Final skill"), `${rec.final.name}: ${rec.final.why.replace(/^your final skill, ?/, "")}`));
  if (next) {
    const now = new Set([rec.mains[0]?.name, rec.boss?.name, ...rec.supports.map((s) => s.name)]);
    const add = [next.rec.mains[0]?.name, next.rec.boss?.name, ...next.rec.supports.map((s) => s.name)].filter((n) => n && !now.has(n));
    if (add.length) rows.push(line("change", `${next.swap ? "Swap" : "Change"} at ${next.fromLevel}: ${add.join(", ")}`));
  }
  box.replaceChildren(pobBox, ...rows);
  ratePob(rec, level);
}

/** PoB's numbers for each option on your own character (tree at your level, gear, gems). */
const pobBox = el("div", "pobrate", "");
let rated = "";

/** What each option would be as a PoB socket group: your copied gem if you have it, else the plan's. */
function candidates(rec: Recommendation, level: number): { name: string; text: string; mine: boolean }[] {
  const mine = loadMyGems().skills;
  const gl = maxGemLevel(level);
  const sockets = socketsAt(level);
  const out = new Map<string, { name: string; text: string; mine: boolean }>();
  for (const s of mine) out.set(s.main.name, { name: s.main.name, text: pobSkillText(s), mine: true });
  const add = (name: string | undefined, supports: string[]) => {
    if (!name || out.has(name)) return;
    out.set(name, { name, text: [`${name} ${gl}/0  1`, ...supports.slice(0, sockets).map((x) => `${x} 1/0  1`)].join("\n"), mine: false });
  };
  add(rec.mains[0]?.name, rec.supports.map((x) => x.name));
  if (rec.boss) add(rec.boss.name, rec.boss.supports);
  for (const m of rec.mains.slice(1)) add(m.name, simOf(m.name, level, [rec.weapon?.name ?? null])?.run.bs ?? []);
  return [...out.values()];
}

function ratePob(rec: Recommendation, level: number) {
  const list = candidates(rec, level);
  const key = `${pobVersion()}|${list.map((c) => c.text).join("|")}`;
  if (key === rated) return;
  rated = key;
  void rateSkills(list.map((c) => c.text)).then((rates) => {
    if (rated !== key) return;
    if (!rates) {
      pobBox.replaceChildren();
      return;
    }
    const rows = list.map((c, i) => ({ ...c, r: rates[i] as SkillRate | undefined })).filter((x) => x.r);
    rows.sort((a, b) => b.r!.boss - a.r!.boss);
    const top = rows[0]?.r!.boss || 1;
    const head = line("k", "On your character (PoB): boss · clear DPS");
    head.title = "Path of Building with your tree at this level, your gear and your copied gems. Skills that spend Power Charges are counted without them.";
    // PoB can't see a core like Herald of Chayula's Decay: say so next to its numbers.
    const core = rec.core;
    const blind = core ? [line("sub", `PoB doesn't count ${core.skill}'s Decay: these numbers leave out your build's core.`)] : [];
    // Our own count of it: Decay per Hit times Hits per second, and 1 Chaos damage per Decay when the explosion consumes it.
    const decayPerSec = (name: string, r: SkillRate) =>
      core?.perHit && r.speed && core.hits.includes(name) ? Math.round(core.perHit * r.speed) : 0;
    const feeds = rows.map((x) => ({ name: x.name, d: decayPerSec(x.name, x.r!) })).filter((x) => x.d > 0);
    if (core && feeds.length) {
      const f = feeds.reduce((a, b) => (b.d > a.d ? b : a));
      const p = line("sub", el("span", "k", "Decay (our count)"), `${f.name} stacks ~${f.d} Decay per second on a boss: Dreamer's Wrath after 5 s of Hits explodes for ~${5 * f.d} Chaos damage on top of PoB's Explosion number.`);
      p.title = `${core.perHit} Decay per Hit (gem level ${core.gemLevel}) x Hits per second from PoB. 1 Chaos damage per Decay consumed, before your Chaos damage modifiers. One target; Chain, Fork and Ricochet spread it to more.`;
      blind.push(p);
    }
    pobBox.replaceChildren(
      head,
      ...blind,
      ...rows.map((x) => {
        const p = line(x.r!.boss >= top * 0.999 ? "best" : null, `${x.name}${x.mine ? " (your gems)" : ""}: `, `${Math.round(x.r!.boss)} · ${Math.round(x.r!.clear)}`, decayPerSec(x.name, x.r!) ? el("span", "why", ` (+${decayPerSec(x.name, x.r!)} Decay/s)`) : "");
        p.title = x.text.replace(/  1/g, "");
        return p;
      }),
    );
  });
}

/** The build and main skill the Gear tab weighs items for. */
export function focus(): {
  profile: Profile | null;
  skill: string | null;
  /** Supports the plan puts in that skill now. */
  supports: string[];
  state: GameState | null;
  act: number | null;
  cls: string | null;
  ascendancy: string | null;
} {
  const level = last?.level ?? 1;
  const step = plan.length ? currentStep(level) : undefined;
  const group = !plan.length && planner ? planner.stages[stageFor(planner, level)].groups.find((g) => g.isMain) : undefined;
  const skill = step ? step.rec.mains[0]?.name ?? null : group?.main.name ?? null;
  const supports = step ? step.rec.supports.map((s) => s.name) : group?.supports.map((s) => s.name) ?? [];
  const act = last?.area_id ? actOf.get(last.area_id) ?? null : null;
  return { profile, skill, supports, state: last, act, cls: planner?.class || profile?.cls || null, ascendancy: planner?.ascendancy ?? null };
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
/** A guide's planner (maxroll, poe.ninja, mobalytics) or a .build file: a build to aim for, not your character. */
export function isGuide(input: string): boolean {
  return input.startsWith("{") || /^https?:\/\/(www\.)?(maxroll\.gg|poe\.ninja|mobalytics\.gg)\//i.test(input);
}

/**
 * One Import for everything: a guide link or .build file becomes the build
 * you aim for; a PoB code or pobb.in link is your character and replaces your
 * gear, gems and tree.
 */
async function importAny(e: Event) {
  e.preventDefault();
  const input = ($("build-code") as HTMLTextAreaElement).value.trim();
  if (!input) return;
  if (isGuide(input)) await importBuild();
  else await importCharacter();
}

/** The build you aim for, leaving your gear, gems and tree as they are. */
async function importBuild() {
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

const characterListeners: ((b: PobBuild) => void)[] = [];
/** Called when you import your own character: the Gear tab takes its gear, gems and tree. */
export function onCharacterImport(f: (b: PobBuild) => void) {
  characterListeners.push(f);
}

/**
 * Your character as it is now, from a PoB code or link: it replaces the old
 * build, gear, gems, tree and thumbs, and becomes the build the advice starts from.
 */
async function importCharacter() {
  const input = ($("build-code") as HTMLTextAreaElement).value.trim();
  const err = $("build-error");
  if (input.startsWith("{")) {
    err.textContent = "Import your character from Path of Building: paste its code or a pobb.in link.";
    return;
  }
  err.textContent = "Importing…";
  try {
    const build = await invoke<PobBuild>("import_build", { input });
    // Gear, gems and tree first: if any of it fails, the old build stays and you see why.
    for (const f of characterListeners) f(build);
    ratings = {};
    localStorage.removeItem(FEEL_STORE);
    save({ kind: "pob", build });
    loaded();
    const set = build.skill_sets[build.active_skill_set - 1] ?? build.skill_sets[0];
    const groups = (set?.groups ?? []).filter((g) => g.enabled && !g.slot).length;
    const tree = build.trees[build.active_tree - 1] ?? build.trees[0];
    $("build-error").textContent = `Imported your character: level ${build.level}, ${groups} skill groups, ${build.items?.length ?? 0} items, ${tree?.nodes.length ?? 0} tree points. Old gems and gear replaced.`;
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
  $("build-import").addEventListener("submit", importAny);
  $("import-target").addEventListener("click", () => void importBuild());
  $("build-files").addEventListener("change", loadFile);
  document.querySelectorAll<HTMLElement>("#tabs span").forEach((t) =>
    t.addEventListener("click", () => setView(t.dataset.view as View)),
  );
  renderPlanner(null);
}
