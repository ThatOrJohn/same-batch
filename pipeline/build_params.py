"""Build pipeline/load_params.json (what load.cypher loads, CLI and browser) from parsed FDA data.

Inputs: data/fda/cascades.json (parse_fda.py), pipeline/store_brands.json,
        pipeline/packages.json (hand-checked package details + entity matches).
Rules (CLAUDE.md): FDA tables list brands per recall row, so brands attach to the
Recall (NAMES_BRAND). Product-[:SOLD_AS]->Brand only when the row lists exactly one
brand, or a package record names the brand. Firms guessed from notice titles keep
that basis on ISSUED_BY; queries that count firms use only basis 'table'.
Usage: python3 -I pipeline/build_params.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import names  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
data = json.load(open(os.path.join(ROOT, "data", "fda", "cascades.json")))
owners = json.load(open(os.path.join(HERE, "store_brands.json")))["brands"]
pk = json.load(open(os.path.join(HERE, "packages.json")))

display = {names.key(o["brand"]): o["brand"] for o in owners}  # prefer curated spelling


def pid(firm, product):
    return f"{names.key(firm) or '?'}|{names.key(product)}"


cascades, recalls, firms, brands = [], [], {}, {}


def firm(name):
    k = names.key(name)
    firms.setdefault(k, {"key": k, "name": name, "aliases": set()})["aliases"].add(name)
    return k


def brand(name):
    k = names.key(name)
    brands.setdefault(k, {"key": k, "name": display.get(k, name), "aliases": set()})["aliases"].add(name)
    return k


for c in data["cascades"]:
    cascades.append({"id": c["id"], "label": c.get("label") or c["title"], "title": c["title"], "hazard": c.get("hazard"), "source": c["source"],
                     "root_date": c.get("root_date"), "root_basis": c.get("root_basis"),
                     "root_date_basis": c.get("root_date_basis"), "current_as_of": c.get("current_as_of"),
                     "archived": c["archived"], "roots": [firm(r) for r in c.get("root", [])]})
    seen = {}
    for r in c["rows"]:
        fk = firm(r["company"]) if r.get("company") else None
        base = f"{c['id']}|{r.get('announced')}|{fk}"
        seen[base] = seen.get(base, 0) + 1
        bks = [brand(b) for b in r.get("brands", [])]
        products = [{"id": pid(r.get("company"), p), "name": p} for p in dict.fromkeys(r.get("products", []))]
        recalls.append({
            "id": base + (f"|{seen[base]}" if seen[base] > 1 else ""), "cascade": c["id"],
            "announced": r.get("announced"), "fda_posted": None,  # not on these pages
            "source": r.get("notice_url") or c["source"], "page": c["source"],
            "title": r.get("notice_title") or r.get("title"), "enforcement_url": r.get("enforcement_url"),
            "firm": fk, "firm_basis": r.get("company_basis"), "root_firm": bool(r.get("root_firm")),
            "products": products, "brands": bks, "brand_text": r.get("brand_text"),
            "product_brand": bks[0] if len(bks) == 1 else None,
        })

# openFDA enforcement records (fetch_openfda.py). Each keeps its cascade basis.
enf_path = os.path.join(ROOT, "data", "openfda", "enforcement.json")
enforcement, reported_as = [], []
if os.path.exists(enf_path):
    by_event = {}
    for r in recalls:
        ev = re.search(r"Event=(\d+)", r.get("enforcement_url") or "")
        if ev:
            by_event.setdefault(ev.group(1), []).append(r["id"])
    by_firm = {}
    for r in recalls:
        by_firm.setdefault((r["cascade"], r["firm"]), []).append(r["id"])
    for e in json.load(open(enf_path))["records"]:
        rn = e["recall_number"]
        enforcement.append({
            "recall_number": rn, "event_id": e.get("event_id"), "firm": firm(e["recalling_firm"]),
            "firm_name": e["recalling_firm"], "product": e.get("product_description"),
            "code_info": " ".join(x for x in (e.get("code_info"), e.get("more_code_info")) if x) or None,
            "reason": e.get("reason_for_recall"), "classification": e.get("classification"),
            "status": e.get("status"), "distribution": e.get("distribution_pattern"),
            "quantity": e.get("product_quantity"), "initiated": e.get("recall_initiation_date"),
            "classified": e.get("center_classification_date"), "reported": e.get("report_date"),
            "source": f'https://api.fda.gov/food/enforcement.json?search=recall_number:"{rn}"',
            "cascades": e["cascades"]})
        for rid in by_event.get(e.get("event_id"), []):
            reported_as.append({"recall": rid, "enf": rn, "status": "documented",
                                "basis": f"FDA cascade table links enforcement event {e['event_id']}"})
        for m in e["cascades"]:
            for rid in by_firm.get((m["cascade"], names.key(e["recalling_firm"])), []):
                if rid not in by_event.get(e.get("event_id"), []):
                    reported_as.append({"recall": rid, "enf": rn, "status": "suspected",
                                        "basis": "same firm (name key) in the same cascade"})

packages, same_as = [], []
for p in pk["packages"]:
    prod = pid(p["firm"], p["product"])
    packages.append({**{k: p[k] for k in ("size", "upc", "date_location", "source")}, "product": prod,
                     "brand": brand(p["brand"]), "use_by_start": p["use_by"][0], "use_by_end": p["use_by"][1]})
for s in pk["same_as"]:
    same_as.append({"a": pid(s["a_firm"], s["a_product"]), "b": pid(s["b_firm"], s["b_product"]),
                    **{k: s[k] for k in ("status", "basis", "source", "source_b")}})

ids = {p["id"] for r in recalls for p in r["products"]}
missing = [x for x in [p["product"] for p in packages] + [s[k] for s in same_as for k in "ab"] if x not in ids]
if missing:
    sys.exit(f"packages.json names products not in the FDA data: {missing}")

out = {"cascades": cascades, "recalls": recalls,
       "firms": [{**f, "aliases": sorted(f["aliases"])} for f in sorted(firms.values(), key=lambda f: f["key"])],
       "brands": [{**b, "aliases": sorted(b["aliases"])} for b in sorted(brands.values(), key=lambda b: b["key"])],
       "owners": [{"brand": brand(o["brand"]), "retailer": o["retailer"], "basis": o["basis"]} for o in owners],
       "packages": packages, "same_as": same_as, "enforcement": enforcement, "reported_as": reported_as}
out["expected"] = {"Cascade": len(cascades), "Recall": len(recalls), "Firm": len(firms), "Brand": len(brands),
                   "Product": len(ids), "Package": len({p["upc"] for p in packages}),
                   "Retailer": len({o["retailer"] for o in owners}), "Enforcement": len(enforcement)}
json.dump(out, open(os.path.join(HERE, "load_params.json"), "w"), indent=1, ensure_ascii=False)
print(" ".join(f"{k}={v}" for k, v in out["expected"].items()), f"same_as={len(same_as)} reported_as={len(reported_as)}")
