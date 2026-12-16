// Path of Building inside the app: your character as PoB sees it (class,
// level, the planned tree at your level, your gear and gems), and real
// before/after numbers for an item you copy. PoB runs in a worker process
// on the Rust side; this file builds what it is sent and reads what comes back.

import type { GearSlot } from "./gear";

export interface PobStats {
  dps: number;
  hit: number;
  speed: number;
  life: number;
  es: number;
  mana: number;
  spirit: number;
  armour: number;
  evasion: number;
  fire: number;
  cold: number;
  lightning: number;
  chaos: number;
  ehp: number;
  str: number;
  dex: number;
  int: number;
}

export interface PobCharacter {
  className: string;
  ascendancy?: string;
  level: number;
  nodes: number[];
  gear: Partial<Record<GearSlot, string>>;
  /** PoB socket groups, main skill first. */
  skills: string[];
  /** Elemental resistance penalty of your act: 0 to -60. */
  resPenalty: number;
  /** Where you are (act null in the endgame): PoB counts quest rewards up to here. */
  act: number | null;
  areaLevel: number;
  /** Other PoB config options, by PoB's name. */
  config?: Record<string, number | string | boolean>;
  /** Choices on nodes that have them: node id -> PoB effect id. */
  variants?: Record<string, number>;
}

export interface PobCompare {
  before: PobStats;
  after: PobStats;
}

/** The main skill as a PoB socket group, from the plan, when you haven't copied your gems. */
export function planSkillText(skill: string | null, supports: string[], gemLevel: number): string[] {
  if (!skill) return [];
  return [[`${skill} ${gemLevel}/0  1`, ...supports.map((s) => `${s} 1/0  1`)].join("\n")];
}

type Row = { label: string; key: keyof PobStats; pct?: boolean };
const ROWS: Row[] = [
  { label: "DPS", key: "dps", pct: true },
  { label: "life", key: "life" },
  { label: "ES", key: "es" },
  { label: "fire res", key: "fire" },
  { label: "cold res", key: "cold" },
  { label: "lightning res", key: "lightning" },
  { label: "chaos res", key: "chaos" },
  { label: "armour", key: "armour" },
  { label: "evasion", key: "evasion" },
  { label: "spirit", key: "spirit" },
  { label: "mana", key: "mana" },
  { label: "EHP", key: "ehp", pct: true },
];

const fmt = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : String(Math.round(v * 10) / 10));

/** What changes with the new item, biggest first in the order players read them. */
export function deltaParts(c: PobCompare): { text: string; good: boolean }[] {
  const out: { text: string; good: boolean }[] = [];
  for (const r of ROWS) {
    const a = c.before[r.key] ?? 0;
    const b = c.after[r.key] ?? 0;
    const d = b - a;
    if (Math.abs(d) < 0.5) continue;
    const pct = r.pct && a > 0 ? ` (${d > 0 ? "+" : ""}${Math.round((d / a) * 1000) / 10}%)` : "";
    const unit = ["fire", "cold", "lightning", "chaos"].includes(r.key) ? "%" : "";
    out.push({ text: `${d > 0 ? "+" : ""}${fmt(d)}${unit} ${r.label}${pct}`, good: d > 0 });
  }
  return out;
}

/** Short summary of PoB's numbers for the character. */
export function statsSummary(s: PobStats): string {
  const parts = [
    `${fmt(s.dps)} DPS`,
    `Life ${fmt(s.life)}`,
    s.es >= 1 ? `ES ${fmt(s.es)}` : "",
    `Res ${fmt(s.fire)}/${fmt(s.cold)}/${fmt(s.lightning)}/${fmt(s.chaos)}`,
    s.ehp >= 1 ? `EHP ${fmt(s.ehp)}` : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

// --- Calls to the Rust side. Outside the app (tests, browser preview) PoB isn't there.

let queue: Promise<unknown> = Promise.resolve();
let sent = "";
let current: PobStats | null = null;
let lastError: string | null = null;
/** Goes up each time PoB has a new character: results for the old one are stale. */
let version = 0;

async function call<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/** One call at a time, in order: a compare must see the character set up before it. */
function serial<T>(f: () => Promise<T>): Promise<T> {
  const p = queue.then(f, f);
  queue = p.catch(() => undefined);
  return p;
}

/** Sends the character to PoB if it changed. Resolves to PoB's stats, or null when PoB isn't available. */
export function setCharacter(c: PobCharacter): Promise<PobStats | null> {
  const json = JSON.stringify(c);
  if (json === sent) return serial(async () => current);
  sent = json;
  return serial(async () => {
    try {
      const r = await call<{ stats?: PobStats; error?: string }>("pob_setup", { character: c });
      if (r.error) throw new Error(r.error);
      current = r.stats ?? null;
      lastError = null;
      version++;
    } catch (e) {
      current = null;
      lastError = String(e);
      sent = "";
    }
    return current;
  });
}

/** Before/after numbers with `raw` in `slot`. */
export function compareItem(slot: GearSlot, raw: string): Promise<PobCompare | null> {
  return serial(async () => {
    if (!current) return null;
    try {
      const r = await call<PobCompare & { error?: string }>("pob_compare", { slot, raw });
      return r.error ? null : r;
    } catch {
      return null;
    }
  });
}

export function pobStats(): PobStats | null {
  return current;
}

export function pobError(): string | null {
  return lastError;
}

export interface SkillRate {
  /** DPS on normal monsters and on a boss, PoB's own numbers for your character. */
  clear: number;
  boss: number;
  /** Attacks or casts per second on the boss. */
  speed?: number;
}

/** Clear and boss DPS of each skill (PoB socket group text) on your character. */
export function rateSkills(texts: string[]): Promise<SkillRate[] | null> {
  return serial(async () => {
    if (!current || !texts.length) return null;
    try {
      const r = await call<{ rates?: SkillRate[]; error?: string }>("pob_rate", { skills: texts });
      return r.rates ?? null;
    } catch {
      return null;
    }
  });
}

export function pobVersion(): number {
  return version;
}
