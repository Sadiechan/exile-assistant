"""Tiny Lua table literal -> Python parser, for the tables PoB generates (tree.lua)."""
import json
import re
TOK = re.compile(r'\s*(?:(\{)|(\})|(=)|(,)|\[\s*("(?:[^"\\]|\\.)*"|-?\d+)\s*\]|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|(true|false|nil)|([A-Za-z_]\w*))', re.S)
def tokens(s):
    pos = 0
    out = []
    while True:
        m = TOK.match(s, pos)
        if not m:
            if s[pos:].strip(): raise ValueError(s[pos:pos+50])
            return out
        pos = m.end()
        g = m.groups()
        if g[0]: out.append(('{',))
        elif g[1]: out.append(('}',))
        elif g[2]: out.append(('=',))
        elif g[3]: pass
        elif g[4]: out.append(('key', json.loads(g[4]) if g[4].startswith('"') else int(g[4])))
        elif g[5]: out.append(('val', json.loads(g[5].replace('\\\n', '\\n'))))
        elif g[6]: out.append(('val', float(g[6]) if any(c in g[6] for c in '.eE') else int(g[6])))
        elif g[7]: out.append(('val', {'true': True, 'false': False, 'nil': None}[g[7]]))
        elif g[8]: out.append(('name', g[8]))
def parse(toks, i):
    t = toks[i]
    if t[0] == 'val': return t[1], i + 1
    if t[0] == '{':
        i += 1; d = {}; arr = []
        while toks[i][0] != '}':
            if toks[i][0] in ('key', 'name') and toks[i+1][0] == '=':
                k = toks[i][1]; v, i = parse(toks, i + 2); d[k] = v
            else:
                v, i = parse(toks, i); arr.append(v)
        i += 1
        if d and all(isinstance(k, int) for k in d) and not arr:
            ks = sorted(d)
            if ks == list(range(1, len(ks) + 1)): return [d[k] for k in ks], i
        if arr and not d: return arr, i
        if arr: d.update({i2 + 1: v for i2, v in enumerate(arr)})
        return d, i
    raise ValueError(t)
def load(path):
    s = open(path, encoding='utf-8').read()
    s = s[s.index('return') + 6:]
    toks = tokens(s)
    v, _ = parse(toks, 0)
    return v
