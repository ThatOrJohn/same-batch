# Plan (deadline Thu Dec 11, 6:00 PM PST = 8:00 PM Central)

Order matters: prove the data and Relate before building UI.

## Sat 11/28 – Sun 11/29 · Prove Relate works
- [x] Load `pipeline/seed.json` into `./graph.rl` with the CLI; verify counts.
- [x] Make the five queries in `pipeline/queries.cypher` run; record dialect fixes.
- [x] Browser spike: Relate WASM in a dedicated worker, OPFS store, load seed via `UNWIND $rows`, run Q1. **Test Safari and Chrome.**

## Mon 11/30 – Wed 12/2 · Real data pipeline
- [x] HTML parser for all 17 FDA major-recall pages; diff against `pipeline/seed.json`.
- [x] Fetch linked notices and PDFs and expose reviewed package details. Initial coverage is 14 entries from seven notices across three cascades. Additional notices can be reviewed by cascade with `pipeline/fetch_packages.py --cascade ID`.
- [x] openFDA food enforcement weekly pull; link records to cascades where a source supports it.
- [ ] GitHub Action: fetch → build store → commit diffable export (the changelog). *Written (`refresh-data.yml`); needs a first run on GitHub.*

## Thu 12/3 – Sat 12/5 · Site (first version done 11/28; deploy via `pages.yml`)
- [x] Shopper entry point: select one item, inspect its package and supply-chain connections, then explore related products in its recall cascade.
- [x] Connection view: pick two products → path to shared supplier.
- [x] Reach view: cascade tree, each link opens its source notice.
- [x] Store view + date slider (announcement dates only: no FDA posting dates in the sources).
- [x] "Who keeps showing up?" across cascades.
- [x] Product search with package-check details.

## Sun 12/6 – Mon 12/7 · Extras (cut first if behind)
- [ ] Changelog page from export diffs.
- [ ] `relate serve --mcp` read-only, documented for agents.
- [ ] CI: in-memory fixture graph, query assertions.
- [ ] Optional push to Neo4j Aura.

## Tue 12/8 – Thu 12/11 · Ship
- [ ] README: setup, Relate features used, third-party + AI disclosure, license.
- [ ] Repo topics `relate`, `relate-neo4j-hackathon`; public.
- [ ] ≤2-minute video; screenshots.
- [ ] Submit by Wed 12/10 if at all possible; Thu is buffer.
