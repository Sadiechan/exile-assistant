"""Prepare the Path of Building copy the overlay ships with.

Usage:
    python -I scripts/pob/prepare.py <PathOfBuilding-PoE2 clone> src-tauri/pob

Keeps only what PoB needs to calculate headless (its Lua code and data, the
1.0 passive tree, no images or older trees: about 40 MB), rewrites the few
lines that use PoB's extended LuaJIT syntax (scripts/sim/patch_pob.py), and
adds the overlay's bridge (src-tauri/pob-host). PoB is MIT; its data is
(c) Grinding Gear Games.
"""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "sim"))
import patch_pob  # noqa: E402

LATEST_TREE = "1_0"


def keep(rel):
    parts = rel.replace("\\", "/").split("/")
    if not rel.endswith(".lua"):
        return False
    if parts[0] == "TreeData" and len(parts) > 2 and parts[1] != LATEST_TREE:
        return False
    return True


def main():
    src, dst = sys.argv[1], sys.argv[2]
    # Only what this script writes: src-tauri/pob/README.md stays.
    for old in ("src", "host", "runtime"):
        shutil.rmtree(os.path.join(dst, old), ignore_errors=True)
    n = 0
    for d, _, files in os.walk(os.path.join(src, "src")):
        for name in files:
            full = os.path.join(d, name)
            rel = os.path.relpath(full, os.path.join(src, "src"))
            if keep(rel):
                out = os.path.join(dst, "src", rel)
                os.makedirs(os.path.dirname(out), exist_ok=True)
                shutil.copy2(full, out)
                n += 1
    shutil.copy2(os.path.join(src, "runtime-win32.zip"), os.path.join(dst, "runtime-win32.zip"))
    for f in ("LICENSE.md",):
        if os.path.exists(os.path.join(src, f)):
            shutil.copy2(os.path.join(src, f), os.path.join(dst, f))
    sys.argv = ["patch_pob.py", dst]
    patch_pob.main()
    os.remove(os.path.join(dst, "runtime-win32.zip"))
    host = os.path.join(HERE, "..", "..", "src-tauri", "pob-host")
    shutil.copytree(host, os.path.join(dst, "host"))
    print(f"{n} files -> {dst}")


if __name__ == "__main__":
    main()
