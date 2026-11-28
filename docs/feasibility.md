# Feasibility notes (2026-11-28)

Seed: 5 FDA major-recall cascades, 49 downstream recall rows, 42 firms, 41 brands (`pipeline/seed.json`).

## Verdict
The graph holds up. The payoff is **across** cascades: the same processors and store brands recur year after year.

## Cross-cascade overlaps (computed by pipeline/build_seed.py)
- Firms in 2 cascades: Fresh Creative Foods (cotija '24, cucumbers '24); Taylor Fresh Foods (cotija '24, jalapeños '26); Dairyland/Hardie's (cucumbers '24, jalapeños '26); JFE/Snowfox, Supreme Produce, Walmart (cucumbers '24 and '25); Albertsons (cotija '24, cucumbers '25).
- Retailers via store brands: Walmart (Marketside, Freshness Guaranteed) 5 of 5; Trader Joe's 3; Sprouts 3; H-E-B 2 (cotija '24, jalapeños '26).
- Same labels under different processors: Created Fresh and Jack and Olive (Bix Produce '23, Coastal Companies '25). Owner unverified.

## Demo facts verified against sources
- H-E-B Poblano Caesar Dressing: 12 oz bottle, UPC 41220.94807, use-by 1/14/2024–3/31/2024, date printed below the label. Source: Fresh Creative Foods product list, https://www.fda.gov/media/176078/download
- Trader Joe's Chicken Enchiladas Verde: TJ notice names Rizo-López as the cotija maker; announced 2/7/2024, FDA posted 2/8/2024. Source: https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/trader-joes-recalls-certain-products-containing-cotija-cheese-because-they-may-be-contaminated
- Root-to-first-downstream lag: cotija 27 days (1/11 → 2/7/2024); jalapeños 17 days; cantaloupe 5; Agrotato cucumbers 4; Bedner cucumbers 2.
- Entity resolution example: TJ notice "Cilantro Salad Dressing" SKU 36420 = FCF list "Trader Joe's Cilantro Dressing" UPC 00003.64201. Same bottle, two notices.

## Corrections to the original draft
- The Bedner page names no distributor, only "its wholesale distributor." Find another source or drop the claim.
- FDA cascade tables have no foodservice entries, hence the shopper persona.

## FDA Major Product Recalls index (page updated 8/21/2026)
https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/major-product-recalls
13 current + 4 archived, all food: jalapeños '26, powdered milk '26, cucumbers '24 (Agrotato) and '25 (Bedner), cotija '24, frozen shrimp Cs-137 '25, prepared pasta meals '25, cantaloupe '23, peanut butter '22, onions '21 (ProSource/Keeler) and '20 (Thomson), Almark hard-boiled eggs, Mann Packing '19; archived McCain '18, Mann '17, DKH cheese '17, frozen vegetables '16.
Seeded: jalapeños '26, cucumbers '24 and '25, cotija '24, cantaloupe '23.

## Known risks
- Seed rows came from a page reader, not a parser. The cantaloupe table looks short. Build a real HTML parser.
- Package detail (size, UPC, use-by, date location) lives mostly in linked PDFs and exists for only a few products per cascade.
- The weekly openFDA feed adds recall records, not supplier links. New links still come from reading notices. Say so in the README.
- ~~Draft queries have never run in Relate.~~ All five run on v1.4.0; see below.

## Relate run (2026-11-28, Relate v1.4.0, CLI on macOS)
Loaded `pipeline/seed.json` into `./graph.rl`: 5 Cascade, 49 Recall, 63 Product, 47 Firm, 41 Brand, 6 Retailer, 2 Package, 1 SAME_AS.
Steps: `python3 pipeline/flatten_seed.py` → `relate query --database ./graph.rl --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher` → `python3 pipeline/run_queries.py` (exits non-zero if a query fails or returns no rows).

### Dialect and CLI fixes
- **Little needed changing.** Relate accepted these as written: `ANY SHORTEST` with a `-[]-+` quantified pattern, `collect(DISTINCT …)` + `size()` in `WITH … WHERE`, `SEARCH p IN (FULLTEXT INDEX … FOR $q LIMIT n) SCORE AS score`, `CREATE CONSTRAINT … IF NOT EXISTS`, `CREATE FULLTEXT INDEX … IF NOT EXISTS`. `COLLECT { … }` and `EXISTS { … }` subqueries also work, as do label tests in list comprehensions (`[n IN nodes(p) WHERE n:Recall]`).
- **`--param` values are parsed as JSON.** `--param asOf=2024-03-01` fails with exit 2 ("invalid parameter JSON: trailing characters"). Quote strings that look like numbers or dates: `--param 'asOf="2024-03-01"'`. Bare words stay strings, but quoting every string is safer.
- **Comparing a DATE to a string returns null, with no error.** `r.announced <= $asOf` with a string `$asOf` matched 0 rows; `r.announced <= date($asOf)` matched 24. Dates are stored as `DATE`, so wrap every date parameter in `date()`. (Neo4j does the same, but a silent empty result is easy to miss.)
- `date(null)` returns null, so a missing `fda_posted` loads without special handling.
- Bulk load from the CLI: `--fetch-params seed=file.json` binds a whole JSON document as one parameter, and `UNWIND $seed.recalls AS r` reads it. This matches the browser plan (`UNWIND $rows`).
- Shell gotchas: zsh does not word-split `$VAR`, so use a function or array to hold the relate command. macOS ships bash 3.2, which has no `mapfile`. The query runner is Python for both reasons.
- Not tested yet: the browser/WASM build, OPFS, Safari.

### Model fixes (data, not dialect)
- **Brands are recorded per recall row, not per product.** The FDA tables list brands for a whole row (Fresh Creative Foods → Don Pancho, H-E-B, Trader Joe's). Linking every product to every brand would claim links no source makes. New edge `Recall-[:NAMES_BRAND]->Brand` holds the row's brands. `Product-[:SOLD_AS]->Brand` is created only when the row lists exactly one brand, or a package list names that brand for that product. The edge's `basis` says which.
- **Product identity is `firm|name`.** Names repeat across firms (e.g. "Chicken Street Taco Kit" ×3, "Southwest Chopped Salad Kit" ×2). Q1 matches by name, so a common name can return several paths.
- **Q1:** with an untyped hop (`-[]-+`), the shortest path cut through a shared Brand node (TJ Enchiladas → Trader Joe's brand → FCF recall) and skipped the cascade. Hops are now limited to `COVERS|PART_OF|SAME_AS`, and the cascade and root are read from the first Recall on the path. Demo: TJ Chicken Enchiladas Verde ↔ H-E-B Poblano Caesar Dressing = 4 hops, both in the Rizo-López cotija cascade.
- **Q3:** filters on `announced`, because the seed has **no FDA posting dates**; `fda_posted` is null on every recall. The three-dates rule still stands: the parser needs to collect posting dates. Retailer reach uses `NAMES_BRAND`. A product's own `SOLD_AS` takes precedence: FCF Cilantro Dressing (TJ by package list) no longer shows under H-E-B. Each row says whether its link is `product` or `recall names brand`.
- **SAME_AS:** TJ "Cilantro Salad Dressing" ↔ FCF "Cilantro Dressing" is stored with `status: 'suspected'`. The basis is our own match (SKU 36420 appears inside UPC 00003.64201); no source states the link.
- Retailers that own store brands (Save Mart, Stater Bros., Bristol Farms) have no Retailer node: `brand_owner` lists only 8 brands. Q2 shows the brand with a null store.

## Browser spike (2026-11-28, `@relate/relate-wasm` 1.4.0, `site/spike/`)
- **Chrome 158 / macOS: PASS.** WASM init 55 ms, `RelateDb.open("opfs://samebatch")` 82 ms, 15-statement load 125 ms. Counts match the CLI store, and all five queries return the same first rows as the CLI.
- **OPFS persists across reloads**, full-text index included. The second run skipped the load, and its queries ran in 1–4 ms.
- `load.cypher` and `queries.cypher` run in the browser unchanged. The worker fetches them and splits them like the CLI runner, and the seed is passed as a single `{seed}` parameter.
- Engine errors come back in `envelope.error`; they do not throw. The page treats an error, or zero rows, as a failure.
- Each statement commits on its own (no browser transactions). The worker therefore checks node counts after loading, to catch a partial load.
- One worker holds the OPFS handles. A second tab on the same store will conflict; not tested yet.
- **Safari / macOS: PASS** (tested by John). OPFS wipe-and-load, OPFS persistence after reload, and in-memory all pass, with the same counts and first rows as Chrome. Load took 125 ms with OPFS and 131 ms in memory. Warm queries ran in 4–17 ms (Chrome: 1–4 ms). Safari rounds `performance.now()` to whole milliseconds.
- **Verdict:** OPFS works in both browsers, so no fallback is needed. In-memory works too, if a page ever needs a store outside a worker.
