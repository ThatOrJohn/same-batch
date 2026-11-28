"""Compare the hand-transcribed seed (pipeline/seed.json) with parsed FDA data.

Matches rows by (announcement date, firm key). Prints what the seed missed,
what it has that the page doesn't, and brand/product differences.
Usage: python3 -I pipeline/diff_seed.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import names  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
seed = json.load(open(os.path.join(ROOT, "pipeline", "seed.json")))["cascades"]
parsed = {c["id"]: c for c in json.load(open(os.path.join(ROOT, "data", "fda", "cascades.json")))["cascades"]}
bkeys = lambda bs: sorted({names.key(b) for b in bs})  # noqa: E731

total = {"match": 0, "seed_only": 0, "page_only": 0, "brand_diff": 0}
for cid, c in seed.items():
    p = parsed[cid]
    S = {(d, names.key(f)): (f, prods, brands) for d, f, prods, brands in c["rows"]}
    P = {(r.get("announced"), names.key(r.get("company"))): r for r in p["rows"]}
    print(f"\n## {cid}: seed {len(S)} rows, page {len(P)} rows (page current as of {p['current_as_of']})")
    if c["root_date"] != p.get("root_date"):
        print(f"  root_date: seed {c['root_date']} vs page {p.get('root_date')}")
    for k in sorted(set(S) - set(P), key=str):
        total["seed_only"] += 1
        print(f"  SEED ONLY  {k[0]} {S[k][0]}")
    for k in sorted(set(P) - set(S), key=str):
        total["page_only"] += 1
        print(f"  PAGE ONLY  {k[0]} {P[k].get('company')}: {P[k].get('product_text', '')[:70]}")
    for k in sorted(set(S) & set(P), key=str):
        total["match"] += 1
        sb, pb = bkeys(S[k][2]), bkeys(P[k].get("brands", []))
        if sb != pb:
            total["brand_diff"] += 1
            print(f"  BRANDS     {k[0]} {S[k][0]}: seed {S[k][2]} vs page {P[k].get('brands', [])}")
print("\n", total)
