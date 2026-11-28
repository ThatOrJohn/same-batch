# Same Batch — Relate hackathon entry

@AGENTS.md

## What this is
A static site that traces how one recalled ingredient reaches products sold under different brands and stores. Persona: **grocery shopper** (decided; not restaurant/foodservice — FDA cascade tables have no foodservice entries). Hook: "Two things from two different stores. What did they have in common?"

## Hackathon constraints (Relate by Neo4j, relate.devpost.com/rules)
- Deadline **Dec 11, 2026 6:00 PM PST**. Only work done Nov 11–Dec 11 is judged; disclose any reused code.
- Judging: Relate + connected context 30 · functionality 25 · usefulness 20 · docs/reproducibility 15 · creativity 10.
- Submission: public repo tagged `relate` (+ `relate-neo4j-hackathon`), OSI license, setup steps a judge can run, ≤2-min video or live demo, statement of Relate features + third-party + AI tools used.
- Judges must not need API keys. Never commit keys.
- No personal data about others.

## Architecture (planned)
1. GitHub Action (native `relate` CLI): fetch FDA Major Product Recall pages + linked notices/PDFs and openFDA food enforcement; parse; build the store; commit a diffable export (= the changelog).
2. GitHub Pages site: Relate WASM in a dedicated worker, OPFS store, loaded from the exported JSON via `UNWIND $rows`.
3. Optional: `relate serve --mcp` for agent Q&A, push to Neo4j Aura, CI test on an in-memory fixture graph.

## Relate facts that constrain design (verified in docs 11/27)
- Browser build **cannot open `.rl` files or URLs**; only `:memory:` or `opfs://name`, and OPFS needs a dedicated worker. No transactions in the browser; each statement commits alone.
- Browser spike (`site/spike/`) passes on Chrome and Safari, OPFS persistence included (11/28).
- Shortest-path selectors count hops; **no weighted paths**.
- Full-text (BM25, no stemming/phrases) and vector search exist in WASM; embeddings are user-supplied.
- Points + radius/bbox only; no polygons.
- Cypher dialect differs from Neo4j — check `relate agent-context` and docs `reference/cypher/differences-from-neo4j`.

## Data model (see pipeline/queries.cypher header)
Cascade → ROOTED_AT → Firm; Recall → PART_OF → Cascade; Recall → ISSUED_BY {basis} → Firm; Recall → COVERS → Product; Recall → NAMES_BRAND → Brand (tables list brands per row); Product → SOLD_AS → Brand (only one-brand rows or package lists) → STORE_BRAND_OF → Retailer; Product → SAME_AS → Product (flagged with status + basis + source); Recall → LISTS_PACKAGE → Package → OF → Product; Enforcement (openFDA) → IN_CASCADE {status, basis} → Cascade, → ISSUED_BY → Firm; Recall → REPORTED_AS {status, basis} → Enforcement. Firms and brands are keyed by `pipeline/names.py` `key()`. Every edge keeps `source` URL and `published` date.
Keep three dates distinct: company announcement, FDA posting, package use-by.

## Rules for the data
- Only assert a link a public source documents. Inferred links must be labeled "suspected" with their basis.
- Claim a shared lot/batch only when a source names one. ("Same Batch" is a hook, not a claim.)
- Brand → retailer ownership only for well-established store brands; leave others blank.

## Current state
- Pipeline (`pipeline/build.sh`, stdlib Python + relate CLI, no keys): `fetch_fda.py` (17 pages → gitignored `data/cache/`) → `parse_fda.py` + hand-curated `cascade_meta.json` → `data/fda/cascades.json` (208 rows) → `fetch_openfda.py` → `data/openfda/enforcement.json` (599 records) → `build_params.py` (+ `store_brands.json`, `packages.json`) → `pipeline/load_params.json` → `load.cypher` → `./graph.rl` (untracked) → `run_queries.py` (6 queries + count check).
- Committed data files are the diffable export; `.github/workflows/refresh-data.yml` refreshes about every 6 hours (not yet run on GitHub).
- `seed.json` is the old hand transcription; `diff_seed.py` → `data/seed_diff.txt` shows where it was wrong.
- `site/`: the static site (index.html, app.js, db-worker.js, site-queries.js, style.css). `site/build.sh` → `_site/` (gitignored); `pages.yml` deploys it. `site/spike/` is the old browser spike.
- No FDA posting dates on these pages; Q3 filters on announcement date. openFDA `report_date` is a different date (enforcement report), stored as `Enforcement.reported`.
- Package evidence: 14 entries from seven reviewed notices, including six from the Fresh Creative Foods PDF. `fetch_packages.py` downloads notices and extracts the supported HTML tables; `--cascade ID` collects additional sources for review.
- The opening recall map starts with one product and expands to the related notices and products in its cascade.
- Not done: site not yet tested in Safari or deployed; Pages must be enabled (Settings → Pages → Source: GitHub Actions).
