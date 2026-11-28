#!/usr/bin/env bash
# Assemble the static site into _site/ (served as-is: GitHub Pages or any static server).
# Needs: site/node_modules (cd site && npm ci) and the committed pipeline outputs.
# Local preview: site/build.sh && python3 -m http.server 8765 --bind 127.0.0.1 -d _site
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=_site
rm -rf "$OUT" && mkdir -p "$OUT/data" "$OUT/vendor"
cp site/index.html site/style.css site/app.js site/site-queries.js site/db-worker.js "$OUT/"
cp pipeline/load_params.json pipeline/load.cypher pipeline/queries.cypher "$OUT/data/"
cp -R site/node_modules/@relate/relate-wasm "$OUT/vendor/relate"
rm -f "$OUT/vendor/relate/package.json" "$OUT/vendor/relate/README.md"
# Data version: the worker reloads the browser store only when this changes.
cat pipeline/load_params.json pipeline/load.cypher | shasum -a 256 | cut -c1-16 > "$OUT/data/version.txt"
touch "$OUT/.nojekyll"
echo "built $OUT: $(du -sh "$OUT" | cut -f1)"
