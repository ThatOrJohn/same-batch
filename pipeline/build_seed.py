"""Seed dataset for the recall-cascade feasibility test.

Rows transcribed from FDA "Major Product Recalls" downstream tables
(fetched 2026-11-28 via a page reader, NOT a parser -- completeness must be
re-checked by an HTML parser in the real pipeline). Writes seed.json and
prints cross-cascade overlap stats.
"""
import json
from collections import defaultdict

FDA = "https://www.fda.gov/safety/major-product-recalls/"
CASCADES = {
    "rizo-lopez-2024": {
        "title": "Rizo-López Foods dairy (cotija), Listeria",
        "root": "Rizo-López Foods", "hazard": "Listeria monocytogenes",
        "root_date": "2024-01-11",
        "source": FDA + "2024-recalls-food-products-associated-dairy-products-rizo-lopez-foods-inc-due-potential-risk",
        "rows": [
            ("2024-02-07", "Trader Joe's Company", "Chicken Enchiladas Verde; Cilantro Salad Dressing; Elote Chopped Salad Kit; Southwest Salad", ["Trader Joe's"]),
            ("2024-02-07", "Simply Fresh LLC", "Black Bean 6 Layer Dip", ["Rojo's"]),
            ("2024-02-07", "Fresh Creative Foods", "Cilantro Lime Crema; Everything Sauce Fiesta; Cilantro Cotija Dressing; Poblano Caesar Dressing; Cilantro Dressing; Street Taco Express Meal Kit", ["Don Pancho", "H-E-B", "Trader Joe's"]),
            ("2024-02-08", "Ready Pac Foods", "Southwest Chopped Salad Kit; Bacon Ranch Crunch Kit; Fresh Mex Chopped Kit; Queso Crunch Salad Kit", []),
            ("2024-02-08", "BrightFarms", "Southwest Chipotle Crunch Kit", []),
            ("2024-02-08", "Fresh Express", "Salsa! Ensalada Kit; Southwest Chopped Salad Kit", ["Marketside"]),
            ("2024-02-08", "Albertsons Companies", "Chicken Taco Kits and Meals", ["Albertsons"]),
            ("2024-02-09", "Braga Fresh", "Bacon Ranch Crunch Chopped Salad Kit", ["Marketside"]),
            ("2024-02-09", "Taylor Fresh Foods", "Bacon Ranch Crunch Salad Kit", ["Marketside"]),
            ("2024-02-09", "Fresh and Ready Foods", "Torta sandwiches", []),
            ("2024-02-09", "Dole Fresh Vegetables", "Salad kits", []),
            ("2024-02-09", "The Save Mart Companies", "Chicken Street Taco Kit", ["Save Mart"]),
            ("2024-02-09", "Stater Bros. Markets", "Chicken Street Taco Kit", ["Stater Bros."]),
            ("2024-02-10", "The Perfect Bite Co.", "Mexican Style Street Corn Bites", []),
            ("2024-02-12", "Sprouts Farmers Market", "Chicken Street Taco Kit", ["Sprouts"]),
            ("2024-02-12", "Rico Brand", "Enchiladas", []),
            ("2024-02-13", "MG Foods", "Ham & Cotija Torta Sandwich", []),
            ("2024-02-14", "Bristol Farms", "Chicken Taco Kit", ["Bristol Farms"]),
        ],
    },
    "agrotato-cucumbers-2024": {
        "title": "Agrotato cucumbers (Sonora, MX), Salmonella",
        "root": "Agrotato S.A. de C.V.", "hazard": "Salmonella",
        "root_date": "2024-11-27",
        "source": FDA + "2024-recalls-food-products-associated-americanslicer-whole-cucumbers-grown-agrotato-sa-de-cv-sonora",
        "intermediaries": ["SunFed Produce", "Baloian Farms"],
        "rows": [
            ("2024-11-27", "SunFed Produce", "Whole cucumbers", ["SunFed"]),
            ("2024-11-29", "Baloian Farms", "Whole fresh American cucumbers", ["PAM PAK"]),
            ("2024-12-01", "Russ Davis Wholesale", "Cucumbers and salads with kit", ["Crazy Fresh"]),
            ("2024-12-03", "Walmart Inc.", "Cut cucumber slices", ["Marketside"]),
            ("2024-12-04", "JFE Franchising", "Products with cucumbers", ["Snowfox"]),
            ("2024-12-04", "Supreme Produce", "Items with cucumbers", ["Supreme Produce"]),
            ("2024-12-04", "Yummi Sushi", "Sushi with cucumber", ["Yummi Sushi"]),
            ("2024-12-05", "Dairyland Produce (Hardie's Fresh Foods)", "Whole cucumbers", ["Dairyland Produce"]),
            ("2024-12-06", "F&S Fresh Foods", "Mediterranean party tray", ["F&S Fresh Foods"]),
            ("2024-12-06", "Fresh Creative Foods", "Beef & Lamb Gyro Express Meal Kits", ["Fresh Creative Foods"]),
            ("2024-12-09", "Reser's Fine Foods", "Gyro Family Kit", ["Sprouts"]),
        ],
    },
    "bedner-cucumbers-2025": {
        "title": "Bedner Growers cucumbers (FL), Salmonella",
        "root": "Bedner Growers", "hazard": "Salmonella",
        "root_date": "2025-05-19",
        "source": FDA + "2025-recalls-cucumbers-associated-bedner-growers-inc-boynton-beach-florida-due-potential-risk",
        "rows": [
            ("2025-05-21", "Ukrop's Homestyle Foods", "Marinated cucumber salad", ["Ukrop's"]),
            ("2025-05-21", "Big Y Foods", "Subs, wraps, paninis", ["Big Y"]),
            ("2025-05-22", "The Coastal Companies", "Salads, salsas with cucumbers", ["East Coast Fresh", "TOPS", "Wellsley Farms", "WEIS", "Ahold", "Jack and Olive", "Created Fresh", "Spring and Sprout"]),
            ("2025-05-22", "PennRose Farms", "Whole cucumbers", ["PennRose Farms"]),
            ("2025-05-22", "Walmart Inc.", "Fresh-cut cucumber slices", ["Marketside"]),
            ("2025-05-22", "Albertsons Companies", "Greek salad", ["Albertsons", "Star Market"]),
            ("2025-05-23", "JFE Franchising", "Cucumber items and sushi", ["Snowfox"]),
            ("2025-05-26", "Supreme Produce", "Cucumbers; salad and vegetable trays", ["Supreme Produce"]),
            ("2025-05-28", "Isabelle's Kitchen", "Salads with cucumbers", ["Kings", "Isabelle's Kitchen", "Maple Avenue Foods"]),
        ],
    },
    "cantaloupe-2023": {
        "title": "Cantaloupes (TruFresh / Crown Jewels / Dulcinea), Salmonella",
        "root": "Sofia Produce (TruFresh)", "hazard": "Salmonella",
        "root_date": "2023-11-09",
        "source": FDA + "2023-recalls-food-products-associated-cantaloupes-due-potential-risk-salmonella",
        "rows": [  # reader returned 6 rows; table may be longer -- re-check
            ("2023-11-14", "Vinyard Fruit and Vegetable", "Cantaloupe chunks; fruit mixes", ["Vinyard"]),
            ("2023-11-22", "CF Dallas", "Fresh-cut fruit", ["RaceTrac", "Freshness Guaranteed"]),
            ("2023-11-28", "Kwik Trip", "Fruit cups and trays", ["Kwik Trip"]),
            ("2023-11-28", "Bix Produce", "Fruit cups", ["Created Fresh", "Jack and Olive"]),
            ("2023-11-29", "GHGA", "Fruit cups and trays", ["Sprouts", "Trader Joe's"]),
            ("2023-12-05", "TGD Cuts", "Fresh-cut fruit", []),
        ],
    },
    "jalapenos-2026": {
        "title": "Jalapeños (Sinaloa, MX) via Coast Citrus, Salmonella",
        "root": "Coast Citrus Distributors", "hazard": "Salmonella",
        "root_date": "2026-07-22",
        "source": FDA + "2026-recalls-food-products-associated-fresh-jalapenos-sinaloa-mexico-and-distributed-coast-citrus",
        "rows": [
            ("2026-08-08", "NatureBest Precut & Produce", "Pico de gallo, stuffed mushrooms, soup mix", ["NatureBest", "H-E-B"]),
            ("2026-08-09", "Taylor Fresh Foods", "Dips, salsa, guacamole with jalapeño", ["Trader Joe's", "Freshness Guaranteed"]),
            ("2026-08-11", "Salata Dressings", "Jalapeño avocado dressing", ["Salata"]),
            ("2026-08-12", "Whole Foods Market", "Salsas, guacamole, pico", ["Whole Foods Market"]),
            ("2026-08-12", "Dairyland Produce (Hardie's Fresh Foods)", "Jalapeño peppers 5-lb", ["Dairyland Produce"]),
        ],
    },
}

# Store brands whose retailer is well established. Anything else is left unowned
# rather than guessed (e.g. Created Fresh, Jack and Olive need sourcing).
BRAND_OWNER = {
    "Marketside": "Walmart", "Freshness Guaranteed": "Walmart",
    "H-E-B": "H-E-B", "Trader Joe's": "Trader Joe's", "Sprouts": "Sprouts",
    "Whole Foods Market": "Whole Foods Market", "Albertsons": "Albertsons",
    "Star Market": "Albertsons",
}

# Package-level detail for the demo item (Fresh Creative Foods product list,
# https://www.fda.gov/media/176078/download).
PACKAGES = [
    {"cascade": "rizo-lopez-2024", "processor": "Fresh Creative Foods", "brand": "H-E-B",
     "product": "Poblano Caesar Dressing", "size": "12 oz bottle", "upc": "41220.94807",
     "use_by": ["2024-01-14", "2024-03-31"], "date_location": "Below label on bottle"},
    {"cascade": "rizo-lopez-2024", "processor": "Fresh Creative Foods", "brand": "Trader Joe's",
     "product": "Cilantro Dressing", "size": "12 oz bottle", "upc": "00003.64201",
     "use_by": ["2024-02-19", "2024-05-14"], "date_location": "Below label on bottle",
     "same_as": {"notice": "Trader Joe's recall 2024-02-07", "sku": "36420",
                 "name": "Cilantro Salad Dressing"}},
]


def main():
    firms, brands = defaultdict(set), defaultdict(set)
    retailers = defaultdict(set)
    for cid, c in CASCADES.items():
        for _date, firm, _prods, bl in c["rows"]:
            firms[firm].add(cid)
            for b in bl:
                brands[b].add(cid)
                if b in BRAND_OWNER:
                    retailers[BRAND_OWNER[b]].add(cid)
    multi = lambda d: sorted(((k, sorted(v)) for k, v in d.items() if len(v) > 1),
                             key=lambda kv: -len(kv[1]))
    out = {"cascades": CASCADES, "brand_owner": BRAND_OWNER, "packages": PACKAGES}
    import os
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "seed.json"), "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
    n_rows = sum(len(c["rows"]) for c in CASCADES.values())
    print(f"cascades={len(CASCADES)} recall_rows={n_rows} firms={len(firms)} brands={len(brands)}")
    print("\nFirms in >1 cascade:")
    for k, v in multi(firms): print(f"  {k}: {v}")
    print("\nBrands in >1 cascade:")
    for k, v in multi(brands): print(f"  {k}: {v}")
    print("\nRetailers (via store brands) in >1 cascade:")
    for k, v in multi(retailers): print(f"  {k}: {len(v)} -> {v}")
    # demo check: lag from root recall to first downstream notice
    from datetime import date
    for cid, c in CASCADES.items():
        skip = set(c.get("intermediaries", []))
        first = min(r[0] for r in c["rows"] if r[1] not in skip)
        lag = (date.fromisoformat(first) - date.fromisoformat(c["root_date"])).days
        print(f"lag {cid}: root {c['root_date']} -> first downstream {first} = {lag} days")
    # SKU match inside UPC for the entity-resolution example
    p = PACKAGES[1]
    print("\nTJ SKU 36420 appears in FCF UPC", p["upc"], "->", p["same_as"]["sku"] in p["upc"].replace(".", ""))


main()
