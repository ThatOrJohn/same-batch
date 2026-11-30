# Roadmap

The submission deadline is Friday, December 11, 2026 at 8:00 PM Central (6:00 PM Pacific). See the [official rules](https://relate.devpost.com/rules).

## Sat 11/28 – Sun 11/29 · Prove Relate works

- [x] Load `pipeline/seed.json` into `./graph.rl` with the CLI; verify counts.
- [x] Make the six demo queries in `pipeline/queries.cypher` run; record dialect fixes.
- [x] Browser spike: Relate WASM in a dedicated worker, OPFS store, load seed via `UNWIND $rows`, run Q1. **Test Safari and Chrome.**

## Mon 11/30 – Wed 12/2 · Real data pipeline

- [x] HTML parser for all 17 FDA major-recall pages; diff against `pipeline/seed.json`.
- [x] Fetch linked notices and PDFs and expose reviewed package details. Initial coverage is 14 entries from seven notices across three cascades. Additional notices can be reviewed by cascade with `pipeline/fetch_packages.py --cascade ID`.
- [x] openFDA food enforcement weekly pull; link records to cascades where a source supports it.
- [x] Add `refresh-data.yml` to fetch, rebuild, run the six query checks, commit data changes, and trigger deployment.

## Thu 12/3 – Sat 12/5 · Site (first version done 11/28; deploy via `pages.yml`)

- [x] Shopper entry point: select one item, inspect its package and supply-chain connections, then explore related products in its recall cascade.
- [x] Connection view: pick two products → path to shared supplier.
- [x] Reach view: cascade tree, each link opens its source notice.
- [x] Store view + date slider (announcement dates only: no FDA posting dates in the sources).
- [x] "Who keeps showing up?" across cascades.
- [x] Product search with package-check details.
- [x] Open the cascade with the newest announcement, update distribution when users select a product or company, and show data freshness in the header.

## Before submission · Guided demo and cart search

- [x] Put a **Try 62969** action near the opening graph. Open Check your cart with that code, show the two Marketside notices and their different date and distribution limits, and use the existing product trace to open the cascade.
- [x] Show which field matched and put the notice link next to its lot or date limits. Distinguish exact package codes from text hits and use “No match in the records searched” for empty results. Add reviewed package notices where they improve a specific shopper example.
- [x] Keep each `62969` result’s package limits and source visible when its product opens in the graph. Check the two notice traces, search states, focus handoff, and documented and suspected evidence with the real Relate WASM queries at compact and desktop widths in a DOM harness.
- [x] Verify on the deployed site that both `62969` traces open the correct notice evidence, keyboard activation moves focus to the graph, and a repeat visit reopens the OPFS store in the desktop in-app browser.
- [x] Repeat the guided flow on mobile Safari and Chrome, including scrolling to the graph and reopening the OPFS store.

## Before submission · Ship

- [x] Add a short **Try this first** section to the README. Verify the committed-data site build and offline Relate rebuild from a clean source tree, including all six queries and ten package identifiers. Document how to inspect `graph.rl`.
- [x] Verify the latest Pages deployment succeeded.
- [x] Verify the first `refresh-data` workflow run passes all six queries and triggers a Pages deployment. The workflow had no runs as of Nov 28.
- [x] Verify the required `relate` topic on the public repo. Add the recommended `relate-neo4j-hackathon` topic if missing.
- [x] Record a 90-second demo (two minutes maximum). Start with `62969`, open the package evidence, and trace the product into its cascade. Then show the shortest path between Trader Joe’s Chicken Enchiladas Verde and Fresh Creative Foods Poblano Caesar Dressing. Include the deployed site link and a few screenshots. Devpost also accepts the working demo link in place of the video.
- [x] Aim to submit by Thursday, December 10, with Friday as buffer.

## Stretch · Scan a package barcode

- [x] Prototype **Scan barcode** inside Check your cart (photo flow done 11/28; live camera not started). Start with taking or choosing a photo and decoding UPC-A and EAN-13 on-device. Pass the decoded digits to the existing Relate search and keep manual entry available. Evaluate live rear-camera scanning after the photo flow works on iPhone Safari and Android Chrome.
- [x] Check how full scanned codes match the formats in reviewed notices (`site/barcode.js`: 12-digit, 11 without check digit, 10-digit manufacturer + item; enforcement code text by regex). Still to do: verify on a physical package with iPhone Safari and Android Chrome. Preserve leading zeros and handle equivalent UPC-A and zero-prefixed EAN-13 values without treating arbitrary shorter codes as matches. Use one physical package to verify decoding and a barcode from a full UPC in a reviewed notice to verify the evidence flow. Keep `62969`, which the notices label UPC/PLU, as the typed demo example.
- [x] Show the scanned code and any matching notice’s lot and date limits. Shoppers can compare those limits with the separate print on their package. Use the same coverage wording as manual search when no records match.

The native [`BarcodeDetector` API](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector) has limited browser support. Evaluate a lazily loaded local decoder such as [ZXing WASM](https://github.com/Sec-ant/zxing-wasm) so camera images can stay in the browser. Keep the scanner optional for the submission.

## After submission

- [ ] Try clickable **Ask the graph** questions that run the existing Cypher queries and open the matching path or source evidence.
- [ ] Revisit the changelog page, read-only Relate MCP access, in-memory CI fixtures, and optional Neo4j Aura export.
