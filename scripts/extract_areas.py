"""Genera data/campaign/areas.json a partir de un Client.txt real.

Empareja cada línea `Generating level N area "ID"` con la siguiente
`[SCENE] Set Source [Nombre]` y guarda id, nombre, acto y niveles vistos.
Uso: python -I scripts/extract_areas.py <Client.txt> data/campaign/areas.json
"""
import json
import re
import sys

AREA = re.compile(r'Generating level (\d+) area "([^"]+)"')
SCENE = re.compile(r"\[SCENE\] Set Source \[(.*)\]\s*$")
ACT = re.compile(r"^G(\d+)_")


def main(src: str, dst: str) -> None:
    areas: dict[str, dict] = {}
    pending = None
    with open(src, "rb") as f:
        for raw in f:
            line = raw.decode("utf-8", "replace")
            if m := AREA.search(line):
                pending = (m.group(2), int(m.group(1)))
                continue
            if pending and (m := SCENE.search(line)):
                name = m.group(1).strip()
                if name in ("(null)", "(unknown)", ""):
                    continue
                area_id, level = pending
                pending = None
                act = ACT.match(area_id)
                if not act:
                    continue
                a = areas.setdefault(area_id, {"id": area_id, "name": name, "act": int(act.group(1)), "levels_seen": []})
                if level not in a["levels_seen"]:
                    a["levels_seen"].append(level)
    out = sorted(areas.values(), key=lambda a: (a["act"], min(a["levels_seen"]), a["id"]))
    for a in out:
        a["levels_seen"].sort()
        a["town"] = a["id"].endswith("_town")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{len(out)} áreas escritas en {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
