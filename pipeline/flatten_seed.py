"""Flatten seed.json into the parameter document pipeline/load.cypher expects.

Writes pipeline/load_params.json: {cascades, recalls, owners, packages, same_as}.
Loading: relate query --database ./graph.rl --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher

Brand rule: the FDA tables list brands per recall row, not per product. So every
row brand becomes Recall-[:NAMES_BRAND]->Brand. Product-[:SOLD_AS]->Brand is
asserted only when the row lists exactly one brand, or a package record names
the brand for that exact product.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
seed = json.load(open(os.path.join(HERE, "seed.json")))

# Sources for the entity-resolution example (see docs/feasibility.md).
FCF_LIST = "https://www.fda.gov/media/176078/download"
TJ_NOTICE = ("https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/"
             "trader-joes-recalls-certain-products-containing-cotija-cheese-because-they-may-be-contaminated")


def pid(firm, name):
    return f"{firm}|{name}"


cascades, recalls, packages, same_as = [], [], [], []
for cid, c in seed["cascades"].items():
    cascades.append({"id": cid, "title": c["title"], "hazard": c["hazard"],
                     "root": c["root"], "root_date": c["root_date"], "source": c["source"]})
    for announced, firm, prods, brands in c["rows"]:
        products = [p.strip() for p in prods.split(";") if p.strip()]
        recalls.append({
            "id": f"{cid}|{firm}|{announced}", "cascade": cid, "firm": firm,
            "announced": announced, "fda_posted": None,  # not in seed tables yet
            "source": c["source"],
            "products": [{"id": pid(firm, p), "name": p} for p in products],
            "brands": brands,
            "product_brand": brands[0] if len(brands) == 1 else None,
        })

for p in seed["packages"]:
    prod = pid(p["processor"], p["product"])
    packages.append({"product": prod, "brand": p["brand"], "size": p["size"], "upc": p["upc"],
                     "use_by_start": p["use_by"][0], "use_by_end": p["use_by"][1],
                     "date_location": p["date_location"], "source": FCF_LIST})
    if "same_as" in p:
        s = p["same_as"]
        same_as.append({"a": pid("Trader Joe's Company", s["name"]), "b": prod,
                        "status": "suspected",
                        "basis": f"TJ SKU {s['sku']} appears inside FCF UPC {p['upc']}",
                        "source": TJ_NOTICE, "source_b": FCF_LIST})

out = {"cascades": cascades, "recalls": recalls,
       "owners": [{"brand": b, "retailer": r} for b, r in seed["brand_owner"].items()],
       "packages": packages, "same_as": same_as}
with open(os.path.join(HERE, "load_params.json"), "w") as f:
    json.dump(out, f, indent=1, ensure_ascii=False)
print(f"cascades={len(cascades)} recalls={len(recalls)} "
      f"products={sum(len(r['products']) for r in recalls)} packages={len(packages)}")
