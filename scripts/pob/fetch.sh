#!/usr/bin/env bash
# Fetches Path of Building (PoE2) at the commit in POB_COMMIT and prepares the
# copy the app bundles in src-tauri/pob. Run from the repository root.
set -euo pipefail
sha=$(tr -d '[:space:]' < scripts/pob/POB_COMMIT)
dir=${RUNNER_TEMP:-/tmp}/pob-src
rm -rf "$dir"
git -c init.defaultBranch=main init -q "$dir"
git -C "$dir" -c core.autocrlf=false fetch -q --depth 1 https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git "$sha"
git -C "$dir" -c core.autocrlf=false checkout -q FETCH_HEAD
python -I scripts/pob/prepare.py "$dir" src-tauri/pob
