# Same Batch

Trace a recalled grocery item from its package code to the supplier and other products in the same recall cascade.

[Live demo](https://thatorjohn.github.io/same-batch/) · [Relate by Neo4j Hackathon](https://relate.devpost.com/)

## Try this first

1. [Open Same Batch](https://thatorjohn.github.io/same-batch/), open **Check your groceries**, and choose **Run demo: search 62969**. Compare the date codes and distribution limits on the two Marketside cucumber notices.
2. Select either **Trace the … recall** button. The graph opens the corresponding cascade and keeps the package details and FDA notice in view.
3. Choose **Compare with another product** from a grocery result or a product on the recall map. Pick a suggested product from the same cascade or search by name, brand, or company. Use **Try an example**, then **Trace connection**, to trace Trader Joe’s Chicken Enchiladas Verde and Fresh Creative Foods Poblano Caesar Dressing back to the Rizo Lopez recall.

## Use case

One recalled ingredient can appear in products from several processors, sold under different brands and listed in separate FDA notices. Same Batch helps shoppers check the identifiers on a package and see which other products and retailers the same recall reached. For example, the code `62969` appears in two Marketside cucumber notices with different suppliers, date codes, and distribution limits.

## How it uses Relate

- **Mode** — Single file (`.rl`) for the repo snapshot and CLI. The web app runs Relate WebAssembly in a dedicated worker, using the browser’s Origin Private File System (OPFS) with an in-memory fallback.
- **Why this mode** — A single file gives users a portable graph they can query with the CLI as soon as they clone the repo. OPFS lets the static site run Cypher without a database server and lets returning visitors reopen the graph without reloading the data.
- **What the graph models** — Supplier firms are linked to recall cascades. Recall notices link each cascade to the processors, products, and brands it reached. Package entries tie UPCs, lot codes, and date codes to specific products and notices. Store brands connect to retailers, and openFDA enforcement records extend the graph with documented or suspected links. Relate traverses these relationships to find paths between products and trace an individual package back to its recall and supplier.

## Setup and run

### Query the graph with the CLI

Use Git, Bash, and the [Relate CLI](https://relatedb.ai/docs/get-started/install/). The snapshot was built with Relate 1.4.0. No API keys are required. On macOS or Linux, run:

```sh
curl -sSfL https://relatedb.ai/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
relate --version

git clone https://github.com/ThatOrJohn/same-batch.git
cd same-batch
relate query --database data/same-batch.rl --read-only --mode table \
  --param 'code="62969"' \
  'MATCH (pkg:Package {code_key: $code})<-[:LISTS_PACKAGE]-(r:Recall)-[:PART_OF]->(:Cascade)-[:ROOTED_AT]->(f:Firm)
   RETURN pkg.item AS package, r.announced AS announced, f.name AS supplier
   ORDER BY announced'
```

The query returns two rows for Marketside Fresh Cut Cucumber Slices, linked to Agrotato (December 2024) and Bedner Growers (May 2025).

### Run the site locally

Use Bash, Python 3, and Node.js 18+ with npm. From the repository root, run:

```sh
(cd site && npm ci)
site/build.sh
python3 -m http.server 8765 --bind 127.0.0.1 -d _site
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) and try the same search. The build uses the committed data and the browser loads about 1 MB of graph input on the first visit.

## Where the data lives

- [`data/same-batch.rl`](data/same-batch.rl) is the persistent single-file snapshot for inspection. It was built from [`pipeline/load_params.json`](pipeline/load_params.json) and [`pipeline/load.cypher`](pipeline/load.cypher).
- `./graph.rl` is the local store created by the rebuild commands below.
- `opfs://sb-<data-version>` is the site’s store in each browser. The worker builds it from the same graph inputs served with the site.

To build a fresh `./graph.rl` from the committed inputs without fetching FDA data, run these commands from the root of a fresh checkout. With Python 3 installed, the second command checks the node counts, all six demo queries, and the package-code lookups.

```sh
relate query --database ./graph.rl --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher
python3 -I pipeline/run_queries.py ./graph.rl
```

To inspect the rebuilt store, use the same read-only CLI query above with `--database ./graph.rl`.

Run `pipeline/build.sh` to fetch current FDA pages and openFDA data, regenerate the graph inputs, replace `./graph.rl`, and run the checks. The build reuses the committed FDA archive records. To update those records, run `python3 -I pipeline/fetch_fda.py --archived` followed by `python3 -I pipeline/parse_fda.py`. The site header displays the recorded data-check time in UTC.

## What it answers

- **What connects to this recall?** The opening graph shows the cascade with the newest company announcement. Browse cascades four at a time or search by product, brand or company. Drag nodes to rearrange them or select one for its evidence. Trace a product from the graph or grocery search to open its package identifiers, brands and supplier links.
- **Where was it distributed?** The map shows explicitly listed U.S. states from reviewed company notices and clearly enumerated distribution lists in documented openFDA reports. Select a company or product in the graph to see its notice's coverage, or choose a state to check the map. The optional browser location lookup runs on-device. Reviewed notice coverage is maintained in `data/fda/distribution.json`.
- **What did these have in common?** Shortest path between two products to their shared upstream supplier.
- **What else used it?** Everything a cascade reached, with the notice behind every link.
- **What reached my store, and when was it announced?** Filter by company announcement date, with the past six months selected by default.
- **Who keeps showing up?** Processors and store brands that recur across cascades.
- **Is this thing affected?** Search product names, UPCs and lot codes across the tables and openFDA enforcement reports.
- **Beyond the table:** enforcement reports from firms FDA's cascade table doesn't list, each marked documented or suspected.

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

- Runtime: Relate (`@relate/relate-wasm`, Apache-2.0). **Scan barcode** loads the [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) reader, which uses an MIT JavaScript wrapper and Apache-2.0 ZXing-C++ code. Photos are decoded in the browser. After a scan, an optional link opens the barcode’s product page on [Open Food Facts](https://world.openfoodfacts.org). The pipeline uses only the Python standard library.
- Maps: [us-atlas](https://github.com/topojson/us-atlas) (ISC) provides geometry derived from the U.S. Census Bureau’s 2017 Cartographic Boundary Files. D3 Geo and TopoJSON Client process the geometry at build time.
- Data: FDA.gov pages and openFDA (public, no keys). Not affiliated with FDA.
- AI: Claude Code (Anthropic) and Codex (OpenAI) helped write the pipeline, queries and site.

## License

Same Batch’s original code is licensed under MIT. See [LICENSE](LICENSE). Third-party components and map data retain their own terms. The Pages build serves the [licenses and data credits](https://thatorjohn.github.io/same-batch/licenses/) with the site.

Recall records preserve source links to FDA tables, company notices, and openFDA enforcement reports. FDA website content is generally public domain, and openFDA makes its data available under CC0 1.0 unless otherwise noted. Company-authored materials can carry third-party rights even when FDA hosts them. Same Batch extracts factual details such as UPCs, lot codes, dates, and distribution areas and links to the original notices and attachments. See the [FDA website policies](https://www.fda.gov/about-fda/about-website/website-policies) and [openFDA terms](https://open.fda.gov/terms/).
