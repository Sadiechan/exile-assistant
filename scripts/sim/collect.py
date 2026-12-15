"""Collect the simulation output into data/planner/leveling-sim.json.

Each run: character level, weapon (null for spells), skill, and two support
setups PoB picked: one for clearing (normal monsters, area counts) and one for
bosses. The file keeps, per weapon and level:
  skill -> {"c": clear DPS, "b": boss DPS, "a": area radius in metres,
            "p": projectiles, "cs": clear supports, "bs": boss supports}
and the white weapon base used ("bases"). DPS is for a character with no
passives and a white weapon: only compare skills with each other.
"""
import json
import sys


def sig(x):
    return float(f"{x:.3g}") if x else 0


src, dst = sys.argv[1], sys.argv[2]
runs, bases, errors = {}, {}, []
levels = set()
with open(src) as f:
    for line in f:
        r = json.loads(line)
        if "error" in r:
            errors.append(r)
            continue
        w = r.get("weapon") or "spell"
        lv = str(r["level"])
        levels.add(r["level"])
        c, b = r.get("clear") or {}, r.get("boss") or {}
        entry = {"c": sig(c.get("dps", r.get("base", 0))), "b": sig(b.get("dps", 0))}
        if c.get("aoe"):
            entry["a"] = sig(c["aoe"])
        if c.get("proj") and c["proj"] > 1:
            entry["p"] = c["proj"]
        if c.get("supports"):
            entry["cs"] = c["supports"]
        if b.get("supports"):
            entry["bs"] = b["supports"]
        runs.setdefault(w, {}).setdefault(lv, {})[r["skill"]] = entry
        if r.get("weaponBase"):
            bases.setdefault(w, {})[lv] = r["weaponBase"]
out = {
    "_about": "Path of Building simulation of every skill gem at each campaign level: gem level you can have then, a white weapon base, no passives, supports picked by PoB for the most damage (cs: clearing, normal monsters, area counts; bs: bosses). Made by scripts/sim/run.sh. Compare skills with each other, not with your character sheet.",
    "levels": sorted(levels),
    "runs": runs,
    "bases": bases,
}
with open(dst, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, separators=(",", ":"), sort_keys=True)
    f.write("\n")
print(f"{sum(len(l) for w in runs.values() for l in w.values())} runs, {len(errors)} errors -> {dst}")
for e in errors[:10]:
    print("error:", e.get("level"), e.get("weapon"), e.get("skill"), e.get("error", "")[:200])
