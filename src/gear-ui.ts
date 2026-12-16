// Gear view: Ctrl+C an item in the game and it goes into its slot. Shows how
// good each piece is for your main skill, your stats from gear + tree +
// quests, and what to upgrade next.

import { listen } from "@tauri-apps/api/event";
import gems from "../data/gems.json";
import modsJson from "../data/mods.json";
import { computeStats, GEAR_SLOTS, isTwoHanded, SLOT_LABEL, slotFor, type Gear, type GearSlot, type Stats } from "./gear";
import { fillTemplate, idealStats, parseItem, scoreItem, wantsOf, type Item, type ModDb, type Wants } from "./items";
import { addGem, gemsFromPob, loadMyGems, MY_GEMS_STORE, parseGem, pobSkills, pobSkillText, removeSkill, removeSupport, type MyGems } from "./mygems";
import { focus, onCharacterImport, onPlannerChange, renderPlanner, setView } from "./planner-ui";
import { gemIndex, type GemDb, type PobBuild } from "./planner";
import bases from "../data/bases.json";
import { pobItemToGame, POB_SLOT } from "./pobitem";
import { compareItem, deltaParts, rateSkills, planSkillText, pobError, pobStats, pobVersion, setCharacter, statsSummary, type PobCharacter, type PobCompare } from "./pob";
import { maxGemLevel, resistsAt } from "./stage";
import { allocatedIds, allocatedStats, ascVariants, onTreeChange, purpleFlames, setMyTree, setNeeds } from "./tree-ui";
import { gearFlatEs } from "./needs";

const mods = modsJson as unknown as ModDb;
const findGem = gemIndex(gems as GemDb);
const STORE = "exile-assistant.gear";
const $ = (id: string) => document.getElementById(id)!;

/** Saved as item text, so a newer parser reads old saves again. */
interface Saved {
  slots: Partial<Record<GearSlot, string>>;
  last?: { slot: GearSlot; text: string; prev?: string; prevOff?: string; pob?: PobCompare | "pending" };
}

let saved: Saved = load();
let myGems: MyGems = loadMyGems();

function storeGems() {
  localStorage.setItem(MY_GEMS_STORE, JSON.stringify(myGems));
}

/** Your character for PoB: the planned tree at your level, your gear, and your gems (or the plan's). */
function character(): PobCharacter | null {
  const f = focus();
  if (!f.cls) return null;
  const level = f.state?.level ?? 1;
  return {
    className: f.cls,
    ascendancy: f.ascendancy ?? undefined,
    level,
    nodes: allocatedIds(level),
    gear: { ...saved.slots },
    skills: myGems.skills.length ? pobSkills(myGems) : planSkillText(f.skill, f.supports, maxGemLevel(level)),
    resPenalty: resistsAt({ act: f.act, areaLevel: f.state?.area_level ?? level }).penalty,
    act: f.act,
    areaLevel: f.state?.area_level ?? level,
    // PoB assumes 10; only counted when Waking Dream is allocated.
    config: { purpleFlameStacks: purpleFlames() },
    variants: ascVariants(level),
  };
}

let syncTimer: ReturnType<typeof setTimeout> | undefined;
/** Sends the character to PoB (if it changed) and shows its numbers. */
function syncPob(now = false): Promise<unknown> {
  const go = () => {
    clearTimeout(syncTimer);
    syncTimer = undefined;
    const c = character();
    if (!c) return Promise.resolve();
    const v = pobVersion();
    return setCharacter(c).then((st) => {
      render();
      // Keystones that wait for your gear (Chaos Inoculation) check these numbers.
      setNeeds(st, gearFlatEs(Object.values(c.gear).filter((x): x is string => !!x)));
      // The Build tab rates skills on this character: it needs the new one.
      if (pobVersion() !== v) renderPlanner();
    });
  };
  if (now) return go();
  // A pending sync reads the latest state when it runs, so a busy log doesn't keep pushing it back.
  syncTimer ??= setTimeout(go, 400);
  return Promise.resolve();
}

/** A copied gem: a skill becomes your current skill, a support goes into it. */
function addCopiedGem(text: string): boolean {
  const gem = parseGem(text, (name) => findGem({ name, gem_id: null, skill_id: null }));
  if (!gem) return false;
  if (gem.support && !myGems.skills.length) {
    setView("gear");
    render(`Copy the skill gem ${gem.name} goes in first, then its supports.`);
    return true;
  }
  myGems = addGem(myGems, gem);
  storeGems();
  setView("gear");
  render();
  syncPob();
  return true;
}

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "") as Saved;
  } catch {
    return { slots: {} };
  }
}

function store() {
  localStorage.setItem(STORE, JSON.stringify(saved));
}

function gear(): Gear {
  const g: Gear = {};
  for (const s of GEAR_SLOTS) {
    const t = saved.slots[s];
    const item = t ? parseItem(t, mods) : null;
    if (item) g[s] = item;
  }
  return g;
}

function currentStats(g: Gear): Stats {
  const f = focus();
  const level = f.state?.level ?? 1;
  return computeStats(g, allocatedStats(level), { act: f.act, areaLevel: f.state?.area_level ?? level });
}

/** What items are weighed for: the main skill, and the resistances you are short of right now. */
function wants(g: Gear = gear()): { w: Wants | null; skill: string | null; st: Stats } {
  const f = focus();
  const st = currentStats(g);
  // The skill you really use (your gems), else the one the plan suggests.
  const skill = myGems.skills[myGems.current]?.main.name ?? f.skill;
  if (!f.profile) return { w: null, skill, st };
  const tags = skill ? findGem({ name: skill, gem_id: null, skill_id: null })?.tags : undefined;
  const w = wantsOf(f.profile, tags);
  w.needs = new Set((["fire", "cold", "lightning"] as const).filter((r) => st.resists[r] < 75));
  return { w, skill, st };
}

/** A copied item replaces the one in its slot; the old one is kept for Undo. */
export function equip(text: string) {
  if (addCopiedGem(text)) return;
  const item = parseItem(text, mods);
  if (!item) return;
  const current = gear();
  const { w } = wants(current);
  const slot = slotFor(item, current, (i) => (w ? scoreItem(i, w, mods).score : 0));
  if (!slot) {
    saved.last = undefined;
    store();
    render(`${item.name} isn't a piece of gear the overlay tracks.`);
    return;
  }
  // PoB first sees the character as it is, then the item in its slot.
  void syncPob(true);
  const cmp = compareItem(slot, item.raw);
  const prev = saved.slots[slot];
  const prevOff = slot === "weapon" && isTwoHanded(item) ? saved.slots.offhand : undefined;
  saved.slots[slot] = item.raw;
  if (prevOff) delete saved.slots.offhand;
  const last: NonNullable<Saved["last"]> = { slot, text: item.raw, prev, prevOff, pob: "pending" };
  saved.last = last;
  selected = null;
  store();
  setView("gear");
  render();
  void cmp.then((r) => {
    if (saved.last !== last) return;
    last.pob = r ?? undefined;
    store();
    render();
    syncPob();
  });
}

function undo() {
  const l = saved.last;
  if (!l) return;
  if (l.prev) saved.slots[l.slot] = l.prev;
  else delete saved.slots[l.slot];
  if (l.prevOff) saved.slots.offhand = l.prevOff;
  saved.last = undefined;
  store();
  render();
  syncPob();
}

function el(tag: string, cls: string | null, text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}


function statsLine(st: Stats): HTMLElement[] {
  const res = (["fire", "cold", "lightning", "chaos"] as const).map((r) => {
    const v = st.resists[r];
    const span = el("span", v < 0 ? "bad" : v < 75 && r !== "chaos" ? "low" : "ok", `${r[0].toUpperCase()}${r.slice(1)} ${v}%`);
    span.title = `${r}: ${st.resistsGear[r]}% from gear and tree, ${st.penalty}% act penalty, quest rewards included. Cap 75%.`;
    return span;
  });
  const rows = [el("p", null), el("p", null)];
  rows[0].append(el("span", "k", "Resists"), ...res.flatMap((s, i) => (i ? [" · ", s] : [s])));
  const parts = [
    `Life +${st.life}${st.lifeIncreased ? ` and ${st.lifeIncreased}%` : ""}`,
    st.energyShield ? `ES +${st.energyShield}` : "",
    `Str ${st.str} · Dex ${st.dex} · Int ${st.int}`,
    st.movement ? `Move ${st.movement}%` : "",
    `Spirit ${st.spirit}`,
    st.weaponDps != null ? `Weapon ${st.weaponDps} DPS` : "",
  ].filter(Boolean);
  rows[1].append(el("span", "k", "From gear + tree"), parts.join(" · "));
  return rows;
}

/** Gains and losses against the piece it replaced. */
function delta(now: Item, before: Item | null): string {
  const a = computeStats({ weapon: now } as Gear, [], { act: 1, areaLevel: 1 });
  const b = computeStats(before ? ({ weapon: before } as Gear) : {}, [], { act: 1, areaLevel: 1 });
  const out: string[] = [];
  const d = (label: string, x: number, y: number, suffix = "") => {
    const v = Math.round((x - y) * 10) / 10;
    if (v) out.push(`${v > 0 ? "+" : ""}${v}${suffix} ${label}`);
  };
  if (now.weapon || before?.weapon) d("DPS", now.weapon?.dps ?? 0, before?.weapon?.dps ?? 0);
  d("life", a.life, b.life);
  for (const r of ["fire", "cold", "lightning", "chaos"] as const) d(r, a.resistsGear[r], b.resistsGear[r], "%");
  d("Str", a.str, b.str);
  d("Dex", a.dex, b.dex);
  d("Int", a.int, b.int);
  d("move speed", a.movement, b.movement, "%");
  return out.length ? out.join(", ") : "no change in life, resists, attributes or DPS";
}

let selected: GearSlot | null = null;

/** The item card: the slot you clicked, or else the last item you copied. */
function itemCard(w: Wants | null): HTMLElement[] {
  const l = saved.last;
  const showLast = !selected || l?.slot === selected;
  const slot = showLast ? l?.slot : selected;
  const text = showLast ? l?.text : selected ? saved.slots[selected] : undefined;
  if (!slot || !text) return [];
  const item = parseItem(text, mods);
  if (!item) return [];
  const prev = showLast && l?.prev ? parseItem(l.prev, mods) : null;
  const sc = w ? scoreItem(item, w, mods) : null;
  const box = el("div", "last");
  const title = el("p", "name", `${item.name}`);
  title.append(
    el("span", "meta", ` · ${SLOT_LABEL[slot]} · ilvl ${item.itemLevel}${item.weapon ? ` · ${item.weapon.dps} DPS` : ""}${sc ? ` · score ${sc.score}` : ""}`),
  );
  box.append(title);
  if (sc) {
    const ul = el("ul", "mods");
    for (const r of sc.rated) {
      const li = el("li", r.weight >= 2.5 ? "good" : r.weight >= 1 ? "some" : "none", r.mod.text);
      if (r.mod.tier) li.append(el("span", "tier", ` T${r.mod.tier}${r.mod.quality != null ? ` · ${Math.round(r.mod.quality * 100)}%` : ""}`));
      if (r.mod.kind !== "explicit") li.append(el("span", "tier", ` (${r.mod.kind})`));
      ul.append(li);
    }
    box.append(ul);
  }
  if (!showLast || !l) return [box];
  const vs = `vs ${prev ? prev.name : "empty slot"}: `;
  if (l.pob === "pending") box.append(el("p", "delta", vs + "PoB is calculating…"));
  else if (l.pob) {
    const ch = el("p", "delta", vs);
    ch.title = "Path of Building's numbers for your character with this item, against what you wore";
    const parts = deltaParts(l.pob);
    if (!parts.length) ch.append("no change in PoB's numbers");
    parts.forEach((d, i) => ch.append(...(i ? [", "] : []), el("span", d.good ? "up" : "down", d.text)));
    box.append(ch);
  } else box.append(el("p", "delta", vs + delta(item, prev)));
  const btn = el("button", "undo", prev ? `Undo: put ${prev.name} back` : "Undo");
  btn.addEventListener("click", undo);
  box.append(btn);
  return [box];
}

/** PoB's numbers for your character, when PoB runs (the installed app). */
function pobLine(): HTMLElement[] {
  const s = pobStats();
  const err = pobError();
  if (!s && !err) return [];
  const p = el("p", "pob");
  p.append(el("span", "k", "PoB"), s ? statsSummary(s) : "not available");
  p.title = s
    ? "Path of Building's numbers: your gear, your gems, and the planned tree at your level (with your skips)"
    : `PoB couldn't calculate: ${err}`;
  return [p];
}

/** Your skills from copied gems; PoB rates the one marked main. */
function skillsList(level: number, planSkill: string | null): HTMLElement[] {
  if (!myGems.skills.length) {
    return [
      el(
        "li",
        "hint",
        `Copy (Ctrl+C) your skill gems, then their supports, so PoB counts them.` +
          (planSkill ? ` Until then it uses ${planSkill} at gem level ${maxGemLevel(level)}.` : ""),
      ),
    ];
  }
  return myGems.skills.map((s, i) => {
    const li = el("li", i === myGems.current ? "main" : null);
    const name = el("span", "k", `${s.main.name} ${s.main.level}${s.main.quality ? `/${s.main.quality}%` : ""}`);
    name.title = i === myGems.current ? "Main skill: PoB rates this one, and supports you copy go into it" : "Click to make this your main skill";
    name.addEventListener("click", () => {
      myGems = { ...myGems, current: i };
      storeGems();
      render();
      syncPob();
    });
    li.append(name);
    s.supports.forEach((g) => {
      const b = el("button", "gem", g.name);
      b.title = "Click to take this support out";
      b.addEventListener("click", () => {
        myGems = removeSupport(myGems, i, g.name);
        storeGems();
        render();
        syncPob();
      });
      li.append(" ", b);
    });
    const x = el("button", "gem x", "×");
    x.title = "Forget this skill";
    x.addEventListener("click", () => {
      myGems = removeSkill(myGems, i);
      storeGems();
      render();
      syncPob();
    });
    li.append(" ", x);
    return li;
  });
}

function recommendations(g: Gear, st: Stats, w: Wants | null, level: number): string[] {
  const recs: string[] = [];
  const empty = GEAR_SLOTS.filter((s) => !g[s] && !(s === "offhand" && g.weapon && isTwoHanded(g.weapon)));
  if (empty.length) recs.push(`Copy (Ctrl+C) your ${[...new Set(empty.map((s) => SLOT_LABEL[s]))].join(", ")} to count them.`);
  for (const r of ["fire", "cold", "lightning"] as const) {
    const v = st.resists[r];
    if (v < 75) recs.push(`${r[0].toUpperCase()}${r.slice(1)} resistance ${v}%: ${75 - v}% more to cap${v < 0 ? " (negative: you take extra damage)" : ""}.`);
  }
  if (!w) return recs;
  // The piece worth least for your skill is the cheapest upgrade.
  const scored = GEAR_SLOTS.filter((s) => g[s]).map((s) => ({ s, item: g[s]!, score: scoreItem(g[s]!, w, mods).score }));
  scored.sort((a, b) => a.score - b.score);
  const worst = scored[0];
  if (worst) {
    const ideal = idealStats(worst.item.keys, Math.max(level, 1), w, mods, 4);
    recs.push(
      `Upgrade first: ${SLOT_LABEL[worst.s]} (score ${worst.score}). Look for ` + ideal.map((s) => fillTemplate(s.template, s.best)).join(", ") + ".",
    );
  }
  return recs;
}

function render(note?: string) {
  const f = focus();
  const level = f.state?.level ?? 1;
  const g = gear();
  const { w, skill, st } = wants(g);
  $("gear-title").textContent = skill ? `Gear for ${skill}` : "Gear";
  $("gear-title").title = "Scores weigh each stat for your main skill, and resistances you are short of count more.";
  $("gear-last").replaceChildren(...(note ? [el("p", "hint", note)] : itemCard(w)));
  $("gear-stats").replaceChildren(...pobLine(), ...statsLine(st));
  $("gear-skills").replaceChildren(...skillsList(level, skill));
  $("gear-recs").replaceChildren(...recommendations(g, st, w, level).map((r) => el("li", null, r)));
  $("gear-doll").replaceChildren(...GEAR_SLOTS.map((sl) => slotCell(sl, g[sl], w)));
}

const SHORT: Record<GearSlot, string> = {
  weapon: "Weapon",
  offhand: "Off-hand",
  helmet: "Helmet",
  body: "Body",
  gloves: "Gloves",
  boots: "Boots",
  belt: "Belt",
  amulet: "Amulet",
  ring1: "Ring",
  ring2: "Ring",
};

/** One slot of the inventory layout: name and score, coloured by how good it is for you. */
function slotCell(s: GearSlot, item: Item | undefined, w: Wants | null): HTMLElement {
  const score = item && w ? scoreItem(item, w, mods).score : null;
  const tone = score == null ? "" : score >= 60 ? " great" : score >= 35 ? " fine" : " weak";
  const cell = el("div", `slot ${s}${item ? tone : " empty"}${selected === s ? " sel" : ""}`);
  cell.append(el("span", "lbl", SHORT[s]));
  if (item) {
    cell.append(el("span", "nm", item.name));
    if (score != null) cell.append(el("span", "sc", String(score)));
    cell.title = [item.name, ...(item.weapon ? [`${item.weapon.dps} DPS`] : []), "Click to see this item"].join("\n");
  } else {
    const off = s === "offhand" && saved.slots.weapon ? parseItem(saved.slots.weapon, mods) : null;
    cell.append(el("span", "nm", off && isTwoHanded(off) ? "two-handed" : "Ctrl+C"));
  }
  cell.addEventListener("click", () => {
    selected = selected === s ? null : s;
    render();
  });
  return cell;
}

/** Your character from PoB: its gear, gems and tree replace what the overlay had. */
function importCharacter(b: PobBuild) {
  const slots: Saved["slots"] = {};
  for (const it of b.items ?? []) {
    const slot = POB_SLOT[it.slot];
    const text = slot ? pobItemToGame(it.text, bases) : null;
    if (slot && text) slots[slot] = text;
  }
  saved = { slots };
  store();
  const set = b.skill_sets[b.active_skill_set - 1] ?? b.skill_sets[0];
  myGems = gemsFromPob(set?.groups ?? [], b.main_group, findGem);
  storeGems();
  const tree = b.trees[b.active_tree - 1] ?? b.trees[0];
  setMyTree(tree?.nodes.length ? { level: b.level, nodes: tree.nodes } : null);
  setView("gear");
  render(
    myGems.skills.length
      ? `Imported your character (level ${b.level}): ${myGems.skills.length} skills, ${Object.keys(slots).length} items and your tree replace the old ones.`
      : "Your PoB has no skill gems: Ctrl+C each skill gem in the game, then its supports.",
  );
  void syncPob(true).then(pickMainSkill);
}

/** After an import: your main skill is the one that hits bosses hardest in PoB, not a buff. */
async function pickMainSkill() {
  if (myGems.skills.length < 2) return;
  const rates = await rateSkills(myGems.skills.map(pobSkillText));
  if (!rates) return;
  let best = myGems.current;
  rates.forEach((r, i) => {
    if (r.boss > (rates[best]?.boss ?? 0)) best = i;
  });
  if (best === myGems.current || !(rates[best]?.boss > 0)) return;
  myGems = { ...myGems, current: best };
  storeGems();
  render();
  syncPob();
}

export async function initGear() {
  onPlannerChange(() => {
    render();
    syncPob();
  });
  onTreeChange(() => syncPob());
  onCharacterImport(importCharacter);
  render();
  syncPob();
  try {
    await listen<string>("item-copied", (e) => equip(e.payload));
  } catch {
    // Outside Tauri (tests, browser preview) there are no events.
  }
}
