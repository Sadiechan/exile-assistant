"""Split simulation jobs into small chunk files, keeping each (level, weapon) together.

PoB keeps some memory per calculation, so each worker process only runs one
chunk (a few hundred calculations) and exits.
"""
import json
import sys

path, size = sys.argv[1], int(sys.argv[2])
chunks, cur, key = [], [], None
with open(path) as f:
    for line in f:
        j = json.loads(line)
        k = (j["level"], str(j["weapon"]))
        if cur and (k != key or len(cur) >= size):
            chunks.append(cur)
            cur = []
        cur.append(line)
        key = k
if cur:
    chunks.append(cur)
# Biggest first, so the slow ones don't end up last.
chunks.sort(key=lambda c: -sum(len(json.loads(l)["supports"]) for l in c))
for i, lines in enumerate(chunks):
    with open(f"{path}.{i:04d}", "w") as f:
        f.writelines(lines)
print(len(chunks))
