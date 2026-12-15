import json, sys
import os
R=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data") + "/"
gems=json.load(open(R+'gems.json')); skills=json.load(open(R+'skills.json'))
unl=json.load(open(R+'planner/gem-unlocks.json')); stats=json.load(open(R+'planner/campaign-stats.json'))
req=stats['gemLevelRequirement']
def gemlv(L): return max(i+1 for i,r in enumerate(req) if r<=L)
def sockets(L): return 5 if L>=65 else 4 if L>=45 else 3 if L>=25 else 2
LEVELS=[int(x) for x in sys.argv[1].split(',')] if len(sys.argv)>1 else [1,4,8,12,16,20,25,30,36,42,48,55,62]
SPEC=["Quarterstaff","Dagger","One Hand Sword","Two Hand Sword","One Hand Mace","Two Hand Mace","Spear","Bow","Crossbow","Talisman"]
NOT_MAIN={"travel","meta","buff","persistent","curse","mark","herald","aura","warcry","banner"}
act=[g for g in gems.values() if not g.get('support') and g['tier']>0 and g['type'] in('Attack','Spell') and not (set(g['tags'])&NOT_MAIN)]
sup=[g for g in gems.values() if g.get('support') and g['tier']>0]
def tm(expr,types):
    st=[]
    for t in expr:
        if t=='AND': b=st.pop() if st else False; a=st.pop() if st else False; st.append(a and b)
        elif t=='OR': b=st.pop() if st else False; a=st.pop() if st else False; st.append(a or b)
        elif t=='NOT': st.append(not (st.pop() if st else False))
        else: st.append(t in types)
    return any(st)
def fits(s,a):
    si=skills.get(s.get('skillId') or ''); ai=skills.get(a.get('skillId') or '')
    if not si or not ai: return True
    types=set(ai['types'])
    if si.get('require') and not tm(si['require'],types): return False
    if si.get('exclude') and tm(si['exclude'],types): return False
    return True
seen=set(); jobs=[]
for L in LEVELS:
    sk=unl['uncutSkillGemItemLevel']; st=unl['supportTierItemLevel']
    supsL=[g for g in sup if st.get(str(g['tier']),999)<=L]
    # Within a family (Rapid Attacks I, II, III) only the best tier you can cut.
    best={}
    for g in supsL:
        fam=(skills.get(g.get('skillId') or '',{}).get('family') or [g['name']])[0]
        if fam not in best or g['tier']>best[fam]['tier']: best[fam]=g
    supsL=list(best.values())
    for g in act:
        if sk.get(str(g['tier']),999)>L: continue
        ws=[w for w in (g.get('weapons') or []) if w in SPEC]
        if g['type']=='Attack':
            if not ws:
                if any(w.startswith('Any') for w in g.get('weapons') or []): ws=SPEC
                else: continue
        else: ws=[None]
        for w in ws:
            k=(L,w,g['name'])
            if k in seen: continue
            seen.add(k)
            jobs.append({"level":L,"gemLevel":gemlv(L),"sockets":sockets(L),"weapon":w,"skill":g['name'],"supports":sorted({x['name'] for x in supsL if fits(x,g)})})
# group by (level, weapon) so each worker rebuilds less often
jobs.sort(key=lambda j:(j['level'],str(j['weapon'])))
print(len(jobs), file=sys.stderr)
for j in jobs: print(json.dumps(j))
