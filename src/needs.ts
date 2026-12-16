// Keystones that only work once your character is ready for them. Chaos
// Inoculation sets Life to 1, so taking it before your gear has Energy Shield
// leaves you with nothing. The Tree tab holds such a keystone back and says
// what to get first, in numbers from PoB and your gear.

/** What PoB says about your character now (without the held keystone). */
export interface NeedStats {
  life: number;
  es: number;
  mana: number;
}

export interface KeystoneNeed {
  /** Your character is ready: take it. */
  met: boolean;
  /** What to get first, with your numbers. */
  text: string;
}

/**
 * Energy Shield your gear gives as you'd count it on the items: the
 * "Energy Shield: N" of each armour piece (its local mods included), or the
 * "+N to maximum Energy Shield" of a ring, amulet or belt.
 */
export function gearFlatEs(items: string[]): number {
  let total = 0;
  for (const raw of items) {
    const base = raw.match(/^Energy Shield: (\d+)/m);
    if (base) {
      total += Number(base[1]);
      continue;
    }
    for (const m of raw.matchAll(/^\+(\d+) to maximum Energy Shield/gm)) total += Number(m[1]);
  }
  return total;
}

const ES_SLOTS = "chest, helmet, gloves, boots and a focus or shield";

/**
 * Chaos Inoculation: your Energy Shield has to replace your Life. Ready when
 * PoB's Energy Shield is at least the Life you'd give up. Flat ES on gear
 * needed: that Life minus the ES you get elsewhere, counted point for point;
 * "increased Energy Shield" on your tree and gear only adds to it, so it's a
 * safe target.
 */
function chaosInoculation(s: NeedStats, flat: number): KeystoneNeed {
  const target = Math.ceil(s.life);
  if (s.life <= 1 || s.es >= target) {
    return { met: true, text: `Ready: ${Math.round(s.es)} Energy Shield covers your ${target} Life.` };
  }
  const elsewhere = Math.max(0, Math.round(s.es) - flat);
  const needFlat = Math.max(0, target - elsewhere);
  return {
    met: false,
    text:
      `Wait for Energy Shield gear: it sets your Life to 1, so you need at least ${target} Energy Shield (your Life now). ` +
      `You have ${Math.round(s.es)} ES, ${flat} of it flat on gear. ` +
      `Get about ${needFlat} flat ES on gear (${needFlat - flat} more) on ${ES_SLOTS}; "increased Energy Shield" on your tree and gear only adds to it.`,
  };
}

function eldritchBattery(s: NeedStats, flat: number): KeystoneNeed {
  // Doubles Mana costs and pays them from Energy Shield: worth it only with more ES than Mana.
  if (s.es >= s.mana) return { met: true, text: `Ready: ${Math.round(s.es)} Energy Shield becomes Mana.` };
  return {
    met: false,
    text: `Wait for Energy Shield gear: it doubles Mana costs and turns ES into Mana. You have ${Math.round(s.es)} ES (${flat} flat on gear) for ${Math.round(s.mana)} Mana; get at least as much ES as Mana first.`,
  };
}

function mindOverMatter(s: NeedStats): KeystoneNeed {
  // All damage hits Mana first, at half recovery: with a small Mana pool it's a second, weaker Life bar.
  const want = Math.ceil(s.life / 2);
  if (s.mana >= want) return { met: true, text: `Ready: ${Math.round(s.mana)} Mana for ${Math.round(s.life)} Life.` };
  return {
    met: false,
    text: `Wait for a bigger Mana pool: all damage is taken from Mana first. You have ${Math.round(s.mana)} Mana; get at least ${want} (half your Life) first.`,
  };
}

function painAttunement(s: NeedStats): KeystoneNeed {
  // Its damage needs you on Low Life all the time: Chaos Inoculation (Life is 1) does that.
  if (s.life <= 1) return { met: true, text: "Ready: you're always on Low Life." };
  return { met: false, text: "Wait: it only pays off on Low Life all the time, which needs Chaos Inoculation (or Life reserved) first." };
}

const RULES: Record<string, (s: NeedStats, flat: number) => KeystoneNeed> = {
  "Chaos Inoculation": chaosInoculation,
  "Eldritch Battery": eldritchBattery,
  "Mind Over Matter": mindOverMatter,
  "Pain Attunement": painAttunement,
};

/** null: no needs, take it when the plan says. */
export function keystoneNeed(name: string, s: NeedStats | null, flat: number): KeystoneNeed | null {
  const rule = RULES[name];
  if (!rule) return null;
  if (!s) return { met: false, text: "Waiting for PoB to check your gear first." };
  return rule(s, flat);
}
