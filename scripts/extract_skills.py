"""Convert Path of Building PoE2's skill data into data/skills.json.

Usage:
    python -I scripts/extract_skills.py <PathOfBuilding-PoE2>/src/Data/Skills data/gems.json data/skills.json

For every gem in gems.json this keeps the granted skill's types, its Spirit
cost (persistent skills), and for
supports the type expression they require or exclude and their gem family.
That is what decides which support can go in which skill.
Skill data (c) Grinding Gear Games; PoB is MIT.
"""

import json
import os
import re
import sys

START = re.compile(r'^skills\["(?P<id>[^"]+)"\] = \{$')
TYPES = re.compile(r"SkillType\.(\w+)")
STRING = re.compile(r'^\t(?P<key>name|description) = (?P<value>".*"),$')
LIST = re.compile(r"^\t(?P<key>skillTypes|requireSkillTypes|excludeSkillTypes|gemFamily|weaponTypes) = \{(?P<body>.*)\},$")
WEAPON = re.compile(r'\["([^"]+)"\] = true')
FAMILY = re.compile(r'"([^"]+)"')
SPIRIT = re.compile(r"^\t\t\[1\] = \{.*\bspiritReservationFlat = (\d+)")


def parse_file(path: str, out: dict) -> None:
    cur = None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            m = START.match(line)
            if m:
                cur = {"support": False}
                out[m["id"]] = cur
                continue
            if cur is None:
                continue
            if line == "}":
                cur = None
                continue
            sp = SPIRIT.match(line)
            if sp and "spirit" not in cur:
                cur["spirit"] = int(sp[1])
                continue
            if line == "\tsupport = true,":
                cur["support"] = True
                continue
            s = STRING.match(line)
            if s:
                cur[s["key"]] = json.loads(s["value"])
                continue
            m = LIST.match(line)
            if not m:
                continue
            key, body = m["key"], m["body"]
            if key == "skillTypes":
                cur["types"] = TYPES.findall(body)
            elif key == "requireSkillTypes":
                cur["require"] = TYPES.findall(body)
            elif key == "excludeSkillTypes":
                cur["exclude"] = TYPES.findall(body)
            elif key == "gemFamily":
                cur["family"] = FAMILY.findall(body)
            elif key == "weaponTypes":
                cur["weapons"] = WEAPON.findall(body)


def main() -> None:
    skills_dir, gems_path, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    raw: dict = {}
    for name in sorted(os.listdir(skills_dir)):
        if name.endswith(".lua") and name.startswith(("act_", "sup_", "other")):
            parse_file(os.path.join(skills_dir, name), raw)
    with open(gems_path, encoding="utf-8") as f:
        gems = json.load(f)
    wanted = {g["skillId"] for g in gems.values() if g.get("skillId")}
    data = {}
    for sid in sorted(wanted):
        s = raw.get(sid)
        if not s:
            continue
        entry = {"name": s.get("name", ""), "types": s.get("types", [])}
        if s["support"]:
            entry["support"] = True
            entry["require"] = s.get("require", [])
            entry["exclude"] = s.get("exclude", [])
            entry["family"] = s.get("family", [])
        if s.get("weapons"):
            entry["weapons"] = s["weapons"]
        if s.get("spirit"):
            entry["spirit"] = s["spirit"]
        if s["support"] and s.get("description"):
            entry["description"] = s["description"]
        data[sid] = entry
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(f"{len(data)} of {len(wanted)} skills -> {dst}")


if __name__ == "__main__":
    main()
