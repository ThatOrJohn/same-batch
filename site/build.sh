#!/usr/bin/env bash
# Assemble the static site into _site/ (served as-is: GitHub Pages or any static server).
# Needs: site/node_modules (cd site && npm ci) and the committed pipeline outputs.
# Local preview: site/build.sh && python3 -m http.server 8765 --bind 127.0.0.1 -d _site
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=_site
rm -rf "$OUT" && mkdir -p "$OUT/data" "$OUT/vendor"
cp site/style.css site/app.js site/site-queries.js site/recall-map.js site/cascade-graph.js site/distribution-map.js site/db-worker.js "$OUT/"
# Render freshness in the initial HTML, independently of the browser graph cache.
python3 -I - <<'PYBUILD'
from datetime import datetime
from pathlib import Path

stamp = Path("data/last-sync.txt").read_text().strip()
fmt = "%Y-%m-%d" if len(stamp) == 10 else "%Y-%m-%dT%H:%M:%SZ"
synced = datetime.strptime(stamp, fmt)
label = synced.strftime("%b %d, %Y" if len(stamp) == 10 else "%b %d, %Y at %H:%M UTC")
html = Path("site/index.html").read_text()
Path("_site/index.html").write_text(html.replace("<!--sync-time-->", f'<time datetime="{stamp}">{label}</time>'))
PYBUILD
cp data/fda/distribution.json "$OUT/data/"
node site/build-state-map.mjs "$OUT/data/us-states.json"
cp pipeline/load_params.json pipeline/load.cypher pipeline/queries.cypher "$OUT/data/"
cp -R site/node_modules/@relate/relate-wasm "$OUT/vendor/relate"
rm -f "$OUT/vendor/relate/package.json" "$OUT/vendor/relate/README.md"
# Data version: the worker reloads the browser store only when this changes.
cat pipeline/load_params.json pipeline/load.cypher | shasum -a 256 | cut -c1-16 > "$OUT/data/version.txt"
touch "$OUT/.nojekyll"
echo "built $OUT: $(du -sh "$OUT" | cut -f1)"
