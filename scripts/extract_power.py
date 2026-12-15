"""Per-level power numbers of active skills, from Path of Building PoE2.

Usage:
    python -I scripts/extract_power.py <PathOfBuilding-PoE2>/src/Data/Skills data/gems.json data/skill-power.json

For every active skill gem a character can cut (tier > 0) this keeps, for gem
levels 1 to 20:
- attacks: the damage multiplier ("Attack Damage: 140% of base") and the
  attack speed modifier of the skill;
- spells: the average base damage of the first stat set (sum of all damage
  types) and the cast time;
- the number of projectiles, when the skill fires more than one.
The planner uses these to rank skills and to say why one is stronger.
Skill data (c) Grinding Gear Games; PoB is MIT.
"""

import json
import os
import re
import sys

START = re.compile(r'^skills\["(?P<id>[^"]+)"\] = \{$')
CAST = re.compile(r"^\tcastTime = ([\d.]+),")
LEVEL = re.compile(r"^\t\t\[(\d+)\] = \{(.*)\},$")
NUM_KEY = re.compile(r"(\w+) = (-?[\d.]+)")
STATSET = re.compile(r"^\t\t\[(\d+)\] = \{$")
STAT_NAME = re.compile(r'^\t\t\t\t"(\w+)",$')
SET_LEVEL = re.compile(r"^\t\t\t\t\[(\d+)\] = \{ (.*?)(?:statInterpolation|actorLevel)")
DAMAGE = re.compile(r"^(?:spell|secondary|attack)_(minimum|maximum)_base_(\w+?)_damage$")
MAX_LEVEL = 20


def blocks(path: str):
    """Yields (skill id, lines of its block)."""
    cur, lines = None, []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            m = START.match(line)
            if m:
                cur, lines = m["id"], []
                continue
            if cur is None:
                continue
            if line == "}":
                yield cur, lines
                cur = None
                continue
            lines.append(line)


def parse(lines: list[str]) -> dict:
    out: dict = {"levels": {}, "stats": [], "setLevels": {}, "setMult": {}}
    section = None
    set_index = None
    for line in lines:
        m = CAST.match(line)
        if m:
            out["cast"] = float(m[1])
            continue
        if line == "\tlevels = {":
            section = "levels"
            continue
        if line == "\tstatSets = {":
            section = "sets"
            continue
        if line.startswith("\t") and not line.startswith("\t\t") and line != "\t},":
            section = None if not line.startswith(("\tlevels", "\tstatSets")) else section
        if section == "levels":
            m = LEVEL.match(line)
            if m:
                out["levels"][int(m[1])] = {k: float(v) for k, v in NUM_KEY.findall(m[2])}
        elif section == "sets":
            m = STATSET.match(line)
            if m:
                set_index = int(m[1])
                sub = None
                continue
            if set_index != 1:
                continue
            if line == "\t\t\tstats = {":
                sub = "stats"
                continue
            if line == "\t\t\tlevels = {":
                sub = "levels"
                continue
            if line == "\t\t\t},":
                sub = None
                continue
            if sub == "stats":
                m = STAT_NAME.match(line)
                if m:
                    out["stats"].append(m[1])
            elif sub == "levels":
                m = SET_LEVEL.match(line)
                if m:
                    vals = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?(?:e-?\d+)?", m[2])]
                    out["setLevels"][int(m[1])] = vals
                    bm = re.search(r"baseMultiplier = ([\d.]+)", line)
                    if bm:
                        out["setMult"][int(m[1])] = float(bm[1])
    return out


def power(raw: dict, attack: bool) -> dict | None:
    levels = range(1, MAX_LEVEL + 1)
    entry: dict = {}
    if attack:
        mult = [raw["levels"].get(i, {}).get("baseMultiplier", raw["setMult"].get(i)) for i in levels]
        if all(v is None for v in mult):
            return None
        # A few levels leave the multiplier out: take the middle of their neighbours.
        for i, v in enumerate(mult):
            if v is None:
                prev = next((mult[j] for j in range(i - 1, -1, -1) if mult[j] is not None), None)
                nxt = next((mult[j] for j in range(i + 1, len(mult)) if mult[j] is not None), None)
                mult[i] = (prev + nxt) / 2 if prev is not None and nxt is not None else (prev or nxt)
        entry["mult"] = [round(v, 3) for v in mult]
        spd = [raw["levels"].get(i, {}).get("attackSpeedMultiplier", 0) for i in levels]
        if any(spd):
            entry["spd"] = [int(v) for v in spd]
    else:
        idx = [i for i, s in enumerate(raw["stats"]) if DAMAGE.match(s)]
        if not idx:
            return None
        dmg = []
        for i in levels:
            vals = raw["setLevels"].get(i)
            if not vals or max(idx) >= len(vals):
                return None
            dmg.append(round(sum(vals[j] for j in idx) / 2, 1))
        entry["dmg"] = dmg
        entry["cast"] = raw.get("cast", 1)
        entry["types"] = sorted({DAMAGE.match(raw["stats"][j])[2] for j in idx})
    if "base_number_of_projectiles" in raw["stats"]:
        j = raw["stats"].index("base_number_of_projectiles")
        vals = raw["setLevels"].get(1)
        if vals and j < len(vals) and vals[j] > 1:
            entry["proj"] = int(vals[j])
    return entry


def main() -> None:
    skills_dir, gems_path, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    with open(gems_path, encoding="utf-8") as f:
        gems = json.load(f)
    wanted = {
        g["skillId"]: g["type"]
        for g in gems.values()
        if g.get("skillId") and not g.get("support") and g.get("tier", 0) > 0 and g.get("type") in ("Attack", "Spell")
    }
    data = {}
    for name in sorted(os.listdir(skills_dir)):
        if not (name.endswith(".lua") and name.startswith("act_")):
            continue
        for sid, lines in blocks(os.path.join(skills_dir, name)):
            if sid not in wanted:
                continue
            p = power(parse(lines), wanted[sid] == "Attack")
            if p:
                data[sid] = p
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(f"{len(data)} of {len(wanted)} skills -> {dst}")


if __name__ == "__main__":
    main()
