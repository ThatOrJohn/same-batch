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

## Data model (draft — see pipeline/queries.cypher)
Cascade → ROOTED_AT → Firm; Recall → PART_OF → Cascade; Recall → ISSUED_BY → Firm; Recall → COVERS → Product; Product → SOLD_AS → Brand → STORE_BRAND_OF → Retailer; Product → SAME_AS → Product (entity resolution, flagged with basis + source); Package → OF → Product. Every edge keeps `source` URL and `published` date.
Keep three dates distinct: company announcement, FDA posting, package use-by.

## Rules for the data
- Only assert a link a public source documents. Inferred links must be labeled "suspected" with their basis.
- Claim a shared lot/batch only when a source names one. ("Same Batch" is a hook, not a claim.)
- Brand → retailer ownership only for well-established store brands; leave others blank.

## Current state
- `pipeline/`: `build_seed.py` → `seed.json` (5 cascades, 49 rows, transcribed by a page reader — may be incomplete); `flatten_seed.py` → `load_params.json` (the JSON both the CLI and browser load); `load.cypher` (schema + load); `queries.cypher` (5 queries, **all run on Relate v1.4.0**); `run_queries.py`.
- `./graph.rl`: local store built from the seed (untracked).
- `docs/feasibility.md`: findings, dialect fixes, model changes (NAMES_BRAND). `docs/plan.md`: dated plan.
- Seed has no FDA posting dates; Q3 filters on announcement date until the parser collects them.
