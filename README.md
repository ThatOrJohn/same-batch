# Same Batch

> Pick a recalled grocery item. Follow its package, brand and supplier to the other products in its recall.

Same Batch traces food recalls through their supply chain: one recalled ingredient, the processors who used it, the brands and stores it reached, and what to check on the package. It runs entirely in your browser on [Relate](https://relatedb.ai), an embedded graph database.

**Status:** early build for the Relate by Neo4j hackathon (Nov 11 – Dec 11, 2026).

## Try it

https://thatorjohn.github.io/same-batch/

Works in current Chrome and Safari. The first visit loads ~1 MB of recall data into a graph stored in your browser (OPFS); later visits reopen it.

The header shows the last successful online data refresh in UTC. The original snapshot records only its date. Offline rebuilds preserve the recorded sync time.

## What it answers

- **What connects to this recall?** The opening graph shows the cascade with the newest company announcement. Browse cascades four at a time or search by product, brand or company. Drag nodes to rearrange them or select one for its evidence. Trace a product from the graph or cart search to open its package identifiers, brands and supplier links.
- **Where was it distributed?** The map shows explicitly listed U.S. states from reviewed company notices and clearly enumerated distribution lists in documented openFDA reports. Select a company or product in the graph to see its notice's coverage, or choose a state to check the map. The optional browser location lookup runs on-device. Reviewed notice coverage is maintained in `data/fda/distribution.json`.
- **What did these have in common?** Shortest path between two products to their shared upstream supplier.
- **What else used it?** Everything a cascade reached, with the notice behind every link.
- **What reached my store, and when was it announced?** Store view with a date slider. (FDA's tables give company announcement dates, not FDA posting dates.)
- **Who keeps showing up?** Processors and store brands that recur across cascades.
- **Is this thing affected?** Search product names, UPCs and lot codes across the tables and openFDA enforcement reports.
- **Beyond the table:** enforcement reports from firms FDA's cascade table doesn't list, each marked documented or suspected.

## Run it locally

Needs Python 3, Node 18+, and the Relate CLI (`curl -sSfL https://relatedb.ai/install.sh | bash`). No API keys.

```sh
# 1. The site, from the committed data
cd site && npm ci && cd ..
site/build.sh
python3 -m http.server 8765 --bind 127.0.0.1 -d _site   # open http://127.0.0.1:8765/

# 2. Rebuild the data and check the queries in the CLI
pipeline/build.sh             # fetch FDA + openFDA, parse, load ./graph.rl, run 6 queries
pipeline/build.sh --offline   # same, from the cached pages and committed openFDA pull
```

`pipeline/build.sh` exits non-zero if any query fails, returns no rows, or the node counts don't match.

## How it's built

- `pipeline/`: standard-library Python. It fetches the 17 FDA Major Product Recall pages and openFDA enforcement records, parses them into `data/` (committed; the git history is the changelog), and builds `pipeline/load_params.json`. `load.cypher` loads it into Relate with `UNWIND $seed…`; `queries.cypher` holds the six demo queries.
- `site/`: plain HTML/CSS/ES modules, no framework. Relate WASM runs in a dedicated worker (`db-worker.js`), keeps the graph in OPFS, and runs the same `queries.cypher` the CLI checks.
- `.github/workflows/`: `refresh-data.yml` (fetch about every 6 hours → build → query checks → commit data changes) and `pages.yml` (build and deploy the site).
- Link rules: an edge is `documented` only when a public source states it; anything inferred is `suspected` and carries its basis. See `docs/feasibility.md`.

## Package evidence

The initial set covers 14 package entries from seven notices across the cotija and two cucumber cascades. Search `62969` to see the two Marketside notices with their own date codes and distribution limits. The graph keeps package entries specific to a recall, including variants without a UPC.

An online build downloads the seven reviewed notices and the linked Fresh Creative Foods PDF into `data/cache/notices/`. It extracts the supported Walmart and Ukrop’s tables into `data/fda/package_tables.json`. PDF and prose details are reviewed transcriptions in `pipeline/packages.json`. Offline builds use the committed extracts.

To review more notices, run `python3 -I pipeline/fetch_packages.py --cascade rizo-lopez-2024`. It prints the URL and cached filename for each notice and PDF. Review the source before adding a product mapping.

## Data sources

- FDA Major Product Recalls downstream tables and linked company notices
- openFDA food enforcement reports (weekly)

All public, no API keys.

## Relate capabilities used

- **Browser build** (`@relate/relate-wasm`) in a dedicated worker, with the graph persisted in **OPFS**.
- **Bulk load from one JSON parameter**: `UNWIND $seed.recalls AS r MERGE …`, the same script in the CLI (`--fetch-params`) and the browser.
- **Shortest path selectors**: `ANY SHORTEST (a)-[:COVERS|PART_OF|SAME_AS]-+(b)` connects two products through their cascade.
- **Full-text search**: `SEARCH p IN (FULLTEXT INDEX … FOR $q) SCORE AS score` over product names and enforcement UPC/lot text.
- **Subquery expressions**: `COLLECT { }`, `COUNT { }`, `EXISTS { }`; map projections; uniqueness constraints with `IF NOT EXISTS`.
- **CLI in CI**: the scheduled Action builds the store with the `relate` CLI and fails if a query breaks.

## Third-party and AI tools

- Runtime: Relate (`@relate/relate-wasm`, Apache-2.0). **Scan barcode** loads the [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) reader (MIT, self-hosted under `vendor/zxing/`) only when someone scans; photos are decoded in the browser and never uploaded. After a scan, **Look up product name** sends only the barcode number to [Open Food Facts](https://world.openfoodfacts.org) (community data, ODbL; no key) and labels the name as coming from there, not FDA. The pipeline uses only the Python standard library.
- Data: FDA.gov pages and openFDA (public, no keys). Not affiliated with FDA.
- AI: Claude Code (Anthropic) and Codex (OpenAI) helped write the pipeline, queries and site.

## License

MIT. See [LICENSE](LICENSE). Relate itself is Apache-2.0. Recall data comes from FDA.gov and openFDA, which are public domain U.S. government works.
