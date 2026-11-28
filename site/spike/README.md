# Relate browser spike

Relate WASM (`@relate/relate-wasm` 1.4.0) in a dedicated module worker, opening `opfs://samebatch`. It loads `pipeline/load_params.json` with `pipeline/load.cypher`, one statement at a time, checks node counts, then runs the six queries in `pipeline/queries.cypher`.

```sh
cd site && npm ci && cd ..    # pipeline/load_params.json is committed; pipeline/build.sh regenerates it
python3 -m http.server 8765 --bind 127.0.0.1   # serve the repo root
open http://127.0.0.1:8765/site/spike/
```

Buttons: **OPFS (wipe + reload)** clears and reloads the store; **OPFS** reuses it (reload the page first to check persistence); **In-memory** is the fallback. The page shows PASS or FAIL.
