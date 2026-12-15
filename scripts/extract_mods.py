"""Convert Path of Building PoE2's item mods into data/mods.json.

Usage:
    python -I scripts/extract_mods.py <PathOfBuilding-PoE2>/src/Data/ModItem.lua data/mods.json

Mods are grouped by their text with the numbers taken out ("+# to maximum
Life"). Each template keeps its tags, whether it is a prefix or suffix, and
every tier: the item level it needs, its value ranges and the item types it
can roll on. That is what lets the overlay say how good a roll is for an
item level and which stats to look for.
Item data (c) Grinding Gear Games; PoB is MIT.
"""

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lua_table import load  # noqa: E402

NUM = re.compile(r"\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|(-?\d+(?:\.\d+)?)")


def template(line: str):
    values = []

    def sub(m):
        if m.group(3) is not None:
            v = float(m.group(3))
            values.append([v, v])
        else:
            values.append([float(m.group(1)), float(m.group(2))])
        return "#"

    t = NUM.sub(sub, line)
    return t, values


def clean(v: float):
    return int(v) if v == int(v) else v


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    mods = load(src)
    out: dict = {}
    for mid, m in mods.items():
        if not isinstance(m, dict) or m.get("type") not in ("Prefix", "Suffix"):
            continue
        keys = m.get("weightKey") or []
        vals = m.get("weightVal") or []
        if isinstance(keys, dict):
            keys = [keys[k] for k in sorted(keys)]
        if isinstance(vals, dict):
            vals = [vals[k] for k in sorted(vals)]
        slots = sorted({k for k, v in zip(keys, vals) if v and k != "default"})
        if not slots:
            continue
        lines = [m[i] for i in sorted(k for k in m if isinstance(k, int))]
        if not lines:
            continue
        parts = [template(l) for l in lines]
        key = "\n".join(p[0] for p in parts)
        values = [[clean(a), clean(b)] for p in parts for a, b in p[1]]
        tags = m.get("modTags") or []
        if isinstance(tags, dict):
            tags = [tags[k] for k in sorted(tags)]
        e = out.setdefault(key, {"type": m["type"][0].lower(), "tags": sorted(set(tags)), "tiers": []})
        e["tiers"].append({"lv": m.get("level", 1), "v": values, "s": slots})
    for e in out.values():
        e["tiers"].sort(key=lambda t: (t["lv"], t["v"]))
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(f"{len(out)} mod templates -> {dst}")


if __name__ == "__main__":
    main()
