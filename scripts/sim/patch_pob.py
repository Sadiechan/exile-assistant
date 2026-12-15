"""Make Path of Building PoE2 run on a stock LuaJIT, for the leveling simulation.

Usage:
    python -I scripts/sim/patch_pob.py <copy of PathOfBuilding-PoE2>

PoB ships its own LuaJIT build with a few syntax extensions (x += 1,
a?.b, `continue`, |x| -> y lambdas). This rewrites the handful of lines
that use them into plain Lua 5.1 so HeadlessWrapper.lua runs on Linux. Run it
on a copy: it edits files in place. It also unpacks runtime/lua (xml, dkjson,
base64, sha1) from runtime-win32.zip and adds a stub sha2 module (only used
for the online account login, which the simulation doesn't use).
"""

import os
import re
import sys
import zipfile

COMPOUND = re.compile(r"[a-zA-Z0-9_\])] ?(\+|-|\*|/|\.\.)= ")
COMPOUND_FULL = re.compile(r"([A-Za-z_][A-Za-z0-9_.]*(?:\[[^\]]*\])?) ?(\+|-|\*|/|\.\.)= ((?:(?! end\b| elseif\b| else\b| then\b).)+)")
LAMBDA = re.compile(r"\|([A-Za-z_, ]*)\|\s*->\s*([^}]+?)\s*}")


def read(path):
    with open(path, encoding="utf-8", errors="surrogateescape") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", errors="surrogateescape") as f:
        f.write(text)


def code_part(line):
    """The line before any comment, roughly (strings with -- are rare in PoB)."""
    return line.split("--", 1)[0]


def chain_end(s, i):
    """End of an index chain starting at i: .name, [expr], repeated."""
    while i < len(s):
        if s[i] == "." and i + 1 < len(s) and (s[i + 1].isalpha() or s[i + 1] == "_"):
            i += 1
            while i < len(s) and (s[i].isalnum() or s[i] == "_"):
                i += 1
        elif s[i] == "[":
            depth = 0
            while i < len(s):
                depth += s[i] == "["
                depth -= s[i] == "]"
                i += 1
                if depth == 0:
                    break
        else:
            break
    return i


def chain_start(s, i):
    """Start of the index chain that ends just before i."""
    while i > 0:
        c = s[i - 1]
        if c.isalnum() or c in "_.":
            i -= 1
        elif c == "]":
            depth = 0
            while i > 0:
                i -= 1
                depth += s[i] == "]"
                depth -= s[i] == "["
                if depth == 0:
                    break
        else:
            break
    return i


def safe_nav(line):
    """a.b?.c.d -> (a.b and a.b.c.d); a?.[k] -> (a and a[k])."""
    q = line.index("?.")
    start = chain_start(line, q)
    base = line[start:q]
    rest_start = q + 2 if line[q + 2] == "[" else q + 1
    end = chain_end(line, rest_start)
    return f"{line[:start]}({base} and {base}{line[rest_start:end]}){line[end:]}"


def fix_line(line):
    code = code_part(line)
    if code.lstrip().startswith("---") or not code.strip():
        return line
    if COMPOUND.search(code):
        line = COMPOUND_FULL.sub(lambda m: f"{m[1]} = {m[1]} {m[2]} ({m[3]})", line)
    while "?." in code_part(line):
        line = safe_nav(line)
    if "->" in code and LAMBDA.search(code):
        line = LAMBDA.sub(lambda m: f"function({m[1]}) return {m[2]} end }}", line)
    return line


def fix_continue(lines):
    """`continue` -> goto a label at the end of the enclosing loop."""
    n = 0
    ind = lambda s: len(s) - len(s.lstrip("\t"))
    i = 0
    while i < len(lines):
        code = code_part(lines[i])
        if re.search(r"(?<![:\w])continue(?![:\w])", code) and "goto" not in code and '"' not in code:
            me = ind(lines[i])
            j = i - 1
            while not (ind(lines[j]) < me and re.match(r"\s*(for|while)\b.*\bdo\s*$", lines[j])):
                j -= 1
            k = i + 1
            while not (ind(lines[k]) == ind(lines[j]) and lines[k].strip() == "end"):
                k += 1
            n += 1
            label = f"sim_continue_{n}"
            lines[i] = re.sub(r"(?<![:\w])continue(?![:\w])", f"goto {label}", lines[i])
            lines.insert(k, "\t" * (ind(lines[j]) + 1) + f"::{label}::")
        i += 1
    return lines


def main():
    root = sys.argv[1]
    src = os.path.join(root, "src")
    changed = 0
    for d, _, files in os.walk(src):
        if os.path.basename(d) == "Data" or "/Data/" in d + "/":
            continue
        for name in files:
            if not name.endswith(".lua"):
                continue
            path = os.path.join(d, name)
            old = read(path)
            lines = [fix_line(l) for l in old.split("\n")]
            lines = fix_continue(lines)
            new = "\n".join(lines)
            if new != old:
                write(path, new)
                changed += 1
    rt = os.path.join(root, "runtime")
    with zipfile.ZipFile(os.path.join(root, "runtime-win32.zip")) as z:
        for n in z.namelist():
            if n.startswith("lua/") and n.endswith(".lua"):
                z.extract(n, rt)
    write(os.path.join(rt, "lua", "sha2.lua"), "return { hex_to_bin = function(s) return s end, sha256 = function(s) return s end }\n")
    print(f"patched {changed} files in {src}")


if __name__ == "__main__":
    main()
