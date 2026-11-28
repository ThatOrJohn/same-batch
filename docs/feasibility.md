# Feasibility notes (2026-11-28)

Seed: 5 FDA major-recall cascades, 49 downstream recall rows, 42 firms, 41 brands (`pipeline/seed.json`).

## Verdict
The graph holds up. The payoff is **across** cascades: the same processors and store brands recur year after year.

## Cross-cascade overlaps (computed by pipeline/build_seed.py)
- Firms in 2 cascades: Fresh Creative Foods (cotija '24, cucumbers '24); Taylor Fresh Foods (cotija '24, jalapeños '26); Dairyland/Hardie's (cucumbers '24, jalapeños '26); JFE/Snowfox, Walmart (cucumbers '24 and '25); Albertsons (cotija '24, cucumbers '25). ~~Supreme Produce~~: the 2025 page names Supreme Service Solutions, LLC, so this one is not supported (see the parser section below).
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
- ~~Seed rows came from a page reader, not a parser. The cantaloupe table looks short.~~ Parser built; cantaloupe really has 6 rows. See below.
- Package detail (size, UPC, use-by, date location) lives mostly in linked PDFs and exists for only a few products per cascade.
- The weekly openFDA feed adds recall records, not supplier links. New links still come from reading notices. Say so in the README.
- ~~Draft queries have never run in Relate.~~ All five run on v1.4.0; see below.

## Relate run (2026-11-28, Relate v1.4.0, CLI on macOS)
Loaded `pipeline/seed.json` into `./graph.rl`: 5 Cascade, 49 Recall, 63 Product, 47 Firm, 41 Brand, 6 Retailer, 2 Package, 1 SAME_AS.
Steps (seed era, since replaced by `pipeline/build.sh`): `relate query --database ./graph.rl --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher` → `python3 pipeline/run_queries.py` (exits non-zero if a query fails or returns no rows).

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

## Real pipeline (2026-11-28)
`pipeline/build.sh` runs it end to end. It needs only the Python 3 standard library and the relate CLI, with no API keys. `--offline` reuses the cache.

### FDA pages
- **All 17 pages parse**: 13 current, plus 4 archived on archive-it.org, which FDA links from the index. That gives 208 downstream rows (the seed had 49 rows from 5 pages). The pages use four table layouts. Columns are mapped by header prefix (`parse_fda.py` `COLS`).
- **Each row now has its own source**: the brand or title cell links to the company's notice. 33 rows also link an enforcement event ID (Jif 2, McCain 17, Thomson onions 14).
- **Dates** come in four formats ("02/07/2024", "June 02, 2016", "Oct. 25, 2018", "Nov 16 2018"). The Rizo page has a typo, "02/12/024". It's read as 2024-02-12, with `announced_basis` recording the correction.
- **Company:** 2020-onward pages have a Company column (`company_basis: table`). The 2016–2019 and archived pages list only notice titles, so the firm is a regex guess from the title (`guessed from notice title`). Some guesses are wrong: "Mann Packing Recall … Affects Whole Foods" yields Mann Packing as the firm. Q4 counts only `table` firms.
- **Brands:** "No Brand" means no brand, and trailing "and more" is trimmed. Legal suffixes split off by commas are re-attached ("Dairyland Produce, LLC"). Ambiguous cells such as "Ready to Eat and Star Market" and "Snowfruit & Snowfox" are kept as written.
- **Name keys** (`names.py`): lowercase, accents folded, `&`→and, punctuation and legal suffixes dropped, "dba …" tails cut. One alias so far: HEB → H-E-B. Under these keys, "Walmart Inc." in the 2024 and 2025 tables is the same firm.
- **Root firm, hazard and root date are hand-curated** (`cascade_meta.json`), each quoting its sentence on the page. Where the page gives no date, the parser takes the earliest table row from a root firm and says so. Jif, BMS shrimp, Nate's pasta and DKH cheese have no root date.

### Seed vs page (`data/seed_diff.txt`)
- **Rows:** all 49 seed rows are on the pages. Two firms were renamed: "Baloian Farms of Arizonia Co., Inc" (FDA's spelling), and "Supreme Service Solutions, LLC." in 2025, which the seed had written as "Supreme Produce".
- **Brands:** 17 rows differ, and the seed was wrong more often than not. It dropped brands: Marketside on the Ready Pac and Dole rows, 10 Albertsons banners, Sprig and Sprout and Jack and Olive on the Fresh and Ready row. It invented brands for "No Brand" rows (Sprouts, Bristol Farms). It also tidied FDA's spellings ("Rac Trac" → RaceTrac). The parser keeps FDA's text.

### openFDA enforcement (`data/openfda/enforcement.json`)
- **599 records** from 66 keyless calls; openFDA allows 1,000 a day.
- **418 documented links:** the FDA table links the event ID, or `reason_for_recall` names the root supplier inside the cascade's date window.
- **181 suspected links:** only an ingredient term matches inside the window. The window is root date −14 to +150 days, short enough that the 2024 and 2025 cucumber cascades don't overlap. No record ends up in two cascades.
- **Records name some suppliers but not others.** Searches for Rizo, Agrotato, Bahari/BMS and Deutsch Kase find nothing, so those cascades get only ingredient matches. The 13 "Coast Citrus" records are from 2012, and the window correctly drops them. The 2026 jalapeño recalls aren't in openFDA yet.
- **openFDA rejects non-ASCII search terms** ("jalapeño").
- **Event links can name a different firm.** Event 90285 is the Coblentz Chocolate Company notice on the Jif table, but openFDA files it under "Walnut Creek Chocolate Co Inc". The event link is the only thing tying the two together.
- **`code_info` holds UPCs, lots and use-by dates** for many records. This is the package detail the PDFs were going to supply, and it's full-text indexed (`enforcement_text`).
- **`report_date` is the enforcement-report date**, not the FDA press-release posting date. It's stored separately as `Enforcement.reported`, so `fda_posted` is still empty.

### Graph and queries
- **Store size:** 17 Cascade, 208 Recall, 201 Firm, 123 Brand, 167 Product, 599 Enforcement. The CLI loads it in 0.8 s; Chrome OPFS in 775 ms.
- **Q4 (firms in more than one cascade, table-named only)** finds 12: Albertsons 4, Giant Eagle 3, Bix Produce, Dairyland/Hardie's, F&S Fresh Foods, Fresh Creative Foods, HelloFresh, JFE Franchising, Kroger, Sprouts, Taylor Fresh Foods, Walmart.
- **New Q6, beyond the table:** firms in a cascade's enforcement records that the FDA table doesn't list. For Jif 2022: Euphoria Trading, Desserts by Helen and Taylor Farms Florida, all documented.
- **Dialect/runner gotcha:** a trailing `// comment` inside a statement swallows the rest of it, because the runners join each statement onto one line. Keep comments on their own lines.

## Site (2026-11-28, `site/`, Chrome 158)
- **One page, five views, no build step.** Q1–Q6 come straight from `pipeline/queries.cypher`; `site/site-queries.js` holds only the lookups around them (product list, cascade list, path enrichment, enforcement search).
- **OPFS: one store per data version.** Reopening a store that had been wiped and reloaded several times took about 1.6 s. A fresh store opened in about 0.1 s while empty, and reopening the populated store takes about 0.8 s. So each data version gets its own store (`opfs://sb-<hash>`), and the worker deletes older ones. `data/version.txt` (built by `site/build.sh`) lets a returning visitor skip downloading the 1 MB data file.
- **Reopening is about as slow as loading.** A populated store takes ~0.8 s to reopen, similar to a fresh in-memory load. For now, OPFS mainly saves the download.
- **Reload lock:** on a reload, the old page's worker can still hold the OPFS handles. The worker retries `RelateDb.open` with backoff, and the page terminates its worker on `pagehide`. Without this, a quick reload fell back to memory.
- **Data finding from the cart search:** Reser's Fine Foods' enforcement records list "FCF Item 403953, HEB Poblano Caesar Dressing … UPC 41220 94807", the same UPC as the hand-checked Fresh Creative Foods package. That suggests Reser's is FCF's parent. The records are linked to the cotija cascade only as suspected, because they mention cotija but not Rizo.
