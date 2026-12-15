// Gear view: Ctrl+C an item in the game and it goes into its slot. Shows how
// good each piece is for your main skill, your stats from gear + tree +
// quests, and what to upgrade next.

import { listen } from "@tauri-apps/api/event";
import gems from "../data/gems.json";
import modsJson from "../data/mods.json";
import { computeStats, GEAR_SLOTS, isTwoHanded, SLOT_LABEL, slotFor, type Gear, type GearSlot, type Stats } from "./gear";
import { fillTemplate, idealStats, parseItem, scoreItem, wantsOf, type Item, type ModDb, type Wants } from "./items";
import { focus, onPlannerChange, setView } from "./planner-ui";
import { gemIndex, type GemDb } from "./planner";
import { allocatedStats } from "./tree-ui";

const mods = modsJson as unknown as ModDb;
const findGem = gemIndex(gems as GemDb);
const STORE = "exile-assistant.gear";
const $ = (id: string) => document.getElementById(id)!;

/** Saved as item text, so a newer parser reads old saves again. */
interface Saved {
  slots: Partial<Record<GearSlot, string>>;
  last?: { slot: GearSlot; text: string; prev?: string; prevOff?: string };
}

let saved: Saved = load();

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
  if (!f.profile) return { w: null, skill: f.skill, st };
  const tags = f.skill ? findGem({ name: f.skill, gem_id: null, skill_id: null })?.tags : undefined;
  const w = wantsOf(f.profile, tags);
  w.needs = new Set((["fire", "cold", "lightning"] as const).filter((r) => st.resists[r] < 75));
  return { w, skill: f.skill, st };
}

/** A copied item replaces the one in its slot; the old one is kept for Undo. */
export function equip(text: string) {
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
  const prev = saved.slots[slot];
  const prevOff = slot === "weapon" && isTwoHanded(item) ? saved.slots.offhand : undefined;
  saved.slots[slot] = item.raw;
  if (prevOff) delete saved.slots.offhand;
  saved.last = { slot, text: item.raw, prev, prevOff };
  store();
  setView("gear");
  render();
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

function lastCard(w: Wants | null): HTMLElement[] {
  const l = saved.last;
  if (!l) return [];
  const item = parseItem(l.text, mods);
  if (!item) return [];
  const prev = l.prev ? parseItem(l.prev, mods) : null;
  const sc = w ? scoreItem(item, w, mods) : null;
  const box = el("div", "last");
  const title = el("p", "name", `${item.name}`);
  title.append(el("span", "meta", ` → ${SLOT_LABEL[l.slot]} · ilvl ${item.itemLevel}${sc ? ` · score ${sc.score}` : ""}`));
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
  const ch = el("p", "delta", `vs ${prev ? prev.name : "empty slot"}: ${delta(item, prev)}`);
  box.append(ch);
  const btn = el("button", "undo", prev ? `Undo: put ${prev.name} back` : "Undo");
  btn.addEventListener("click", undo);
  box.append(btn);
  return [box];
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
  $("gear-last").replaceChildren(...(note ? [el("p", "hint", note)] : lastCard(w)));
  $("gear-stats").replaceChildren(...statsLine(st));
  $("gear-recs").replaceChildren(...recommendations(g, st, w, level).map((r) => el("li", null, r)));
  $("gear-slots").replaceChildren(
    ...GEAR_SLOTS.map((s) => {
      const item = g[s];
      const li = el("li", item ? null : "empty");
      li.append(el("span", "k", SLOT_LABEL[s]));
      if (item) {
        li.append(item.name);
        if (w) li.append(el("span", "score", ` ${scoreItem(item, w, mods).score}`));
        if (item.weapon) li.title = `${item.weapon.dps} DPS (${item.weapon.phys} physical, ${item.weapon.ele} elemental, ${item.weapon.chaos} chaos)`;
      } else li.append("—");
      return li;
    }),
  );
}

export async function initGear() {
  onPlannerChange(() => render());
  render();
  try {
    await listen<string>("item-copied", (e) => equip(e.payload));
  } catch {
    // Outside Tauri (tests, browser preview) there are no events.
  }
}
