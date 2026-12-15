#!/bin/sh
# Leveling simulation in Path of Building. Usage:
#   scripts/sim/run.sh <patched PoB copy> [workers]
# Writes data/planner/leveling-sim.json. See scripts/README.md.
set -e
POB="$(cd "$1" && pwd)"; WORKERS="${2:-3}"
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
TMP="${SIM_TMP:-$(mktemp -d)}"
echo "work dir: $TMP"
python3 -I "$HERE/jobs.py" > "$TMP/jobs.jsonl"
python3 -I "$HERE/shard.py" "$TMP/jobs.jsonl" 8 > /dev/null
export POB HERE TMP
ls "$TMP"/jobs.jsonl.* | xargs -P "$WORKERS" -I {} sh -c '
  out="{}.out"
  [ -s "$out" ] && exit 0
  cd "$POB/src" && luajit -e "package.path=\"../runtime/lua/?.lua;\"..package.path" \
    -e "SIM_JOBS=\"{}\" SIM_OUT=\"$out.tmp\" dofile(\"HeadlessWrapper.lua\") dofile(\"$HERE/sim.lua\")" \
    < /dev/null > /dev/null 2>&1 && mv "$out.tmp" "$out"'
cat "$TMP"/jobs.jsonl.*.out > "$TMP/all.jsonl"
python3 -I "$HERE/collect.py" "$TMP/all.jsonl" "$ROOT/data/planner/leveling-sim.json"
