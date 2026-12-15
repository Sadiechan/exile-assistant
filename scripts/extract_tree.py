"""Convert Path of Building PoE2's passive tree into data/tree.json.

Usage:
    python -I scripts/extract_tree.py <PathOfBuilding-PoE2>/src/TreeData/1_0/tree.lua data/tree.json

Keeps, per node: name, GGG string id (what .build files use), stats, kind,
ascendancy, position (computed like PoB's PassiveTree.lua), group and orbit
radius (to draw links as arcs), per-class names of switchable nodes, and links.
Tree data (c) Grinding Gear Games; PoB is MIT.
"""

import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lua_table import load  # noqa: E402


def kind(n: dict) -> str:
    if n.get("classesStart"):
        return "start"
    if n.get("isAscendancyStart"):
        return "ascStart"
    if n.get("isKeystone"):
        return "keystone"
    if n.get("isNotable"):
        return "notable"
    if n.get("isJewelSocket"):
        return "jewel"
    if n.get("isAttribute"):
        return "attribute"
    return "small"


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    tree = load(src)
    groups = tree["groups"]
    group_at = (lambda g: groups[g - 1]) if isinstance(groups, list) else (lambda g: groups[g])
    radii = tree["constants"]["orbitRadii"]
    angles = tree["constants"]["orbitAnglesByOrbit"]
    nodes = {}
    starts = {}
    for nid, n in tree["nodes"].items():
        if not isinstance(n, dict) or n.get("isOnlyImage") or "group" not in n:
            continue
        g = group_at(n["group"])
        o, oi = n.get("orbit", 0), n.get("orbitIndex", 0)
        a = angles[o][oi]
        x = g["x"] + math.sin(a) * radii[o]
        y = g["y"] - math.cos(a) * radii[o]
        out = {
            "n": n.get("name", ""),
            "k": kind(n),
            "x": round(x),
            "y": round(y),
            "c": [],
        }
        if n.get("stringId"):
            out["s"] = n["stringId"]
        if n.get("stats"):
            out["st"] = n["stats"]
        if n.get("ascendancyName"):
            out["a"] = n["ascendancyName"]
        # Group and orbit, so the overlay can draw links along their orbit like the game.
        out["g"] = n["group"]
        if radii[o]:
            out["r"] = radii[o]
        # Switchable nodes show another name and stats for some classes.
        opts = {}
        raw_opts = n.get("options") or {}
        for cls, opt in (raw_opts.items() if isinstance(raw_opts, dict) else []):
            if not isinstance(opt, dict):
                continue
            name, stats = opt.get("name") or out["n"], opt.get("stats") or out.get("st")
            if name != out["n"] or stats != out.get("st"):
                opts[cls] = {"n": name, "st": stats or []}
        if opts:
            out["op"] = opts
        for cls in n.get("classesStart") or []:
            starts[cls] = int(nid)
        nodes[int(nid)] = (out, [c["id"] if isinstance(c, dict) else c for c in n.get("connections") or []])
    # Links are listed one way in the data; the tree is walked both ways.
    links = {nid: set() for nid in nodes}
    for nid, (_, conns) in nodes.items():
        for c in conns:
            if c in nodes and c != nid:
                links[nid].add(c)
                links[c].add(nid)
    classes = {}
    for c in tree["classes"]:
        classes[c["name"]] = [a["name"] for a in c.get("ascendancies", [])]
    used = {out["g"] for out, _ in nodes.values()}
    gpos = {}
    for gid in sorted(used):
        g = group_at(gid)
        gpos[str(gid)] = [round(g["x"]), round(g["y"])]
    data = {"classStarts": starts, "classes": classes, "groups": gpos, "nodes": {}}
    for nid, (out, _) in sorted(nodes.items()):
        out["c"] = sorted(links[nid])
        data["nodes"][str(nid)] = out
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"{len(data['nodes'])} nodes, {len(starts)} class starts -> {dst}")


if __name__ == "__main__":
    main()
