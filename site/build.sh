#!/usr/bin/env bash
# Assemble the static site into _site/ (served as-is: GitHub Pages or any static server).
# Needs: site/node_modules (cd site && npm ci) and the committed pipeline outputs.
# Local preview: site/build.sh && python3 -m http.server 8765 --bind 127.0.0.1 -d _site
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=_site
rm -rf "$OUT" && mkdir -p "$OUT/data" "$OUT/vendor"
cp site/how-it-works.{html,css,js} "$OUT/"
cp site/style.css site/app.js site/barcode.js site/site-queries.js site/recall-map.js site/recall-reasons.js site/cascade-graph.js site/cascade-layout.mjs site/distribution-map.js site/db-worker.js "$OUT/"
# Render freshness in the initial HTML, independently of the browser graph cache.
python3 -I - <<'PYBUILD'
from datetime import datetime
from pathlib import Path

import json, os
from html import escape
from urllib.parse import urlparse

def stamp_html(stamp):
    fmt = "%Y-%m-%d" if len(stamp) == 10 else "%Y-%m-%dT%H:%M:%SZ"
    when = datetime.strptime(stamp, fmt)
    label = when.strftime("%b %d, %Y" if len(stamp) == 10 else "%b %d, %Y at %H:%M UTC")
    return f'<time datetime="{stamp}">{label}</time>'

# Checked: the refresh workflow passes the time of its last successful check (CHECKED_AT);
# otherwise fall back to the last data change recorded in data/last-sync.txt.
checked = os.environ.get("CHECKED_AT") or Path("data/last-sync.txt").read_text().strip()

# Most recent recall: the latest company announcement among the FDA cascade rows.
rows = [(r["announced"], r.get("company") or "", c["id"], r.get("notice_url") or c["source"])
        for c in json.load(open("data/fda/cascades.json"))["cascades"]
        for r in c["rows"] if r.get("announced")]
day, company, cid, url = max(rows)
# Scraped URL: link only to a plain https://*.fda.gov URL. Reject anything browsers and
# urlparse might read differently (backslashes, userinfo, spaces/control characters, ports).
u = urlparse(url)
host = u.hostname or ""
safe = (u.scheme == "https" and u.netloc == host and (host == "fda.gov" or host.endswith(".fda.gov"))
        and url.isascii() and url.isprintable() and not any(c in url for c in ' \\@'))
name = (f'<a href="{escape(url)}" target="_blank" rel="noopener">{escape(company)}</a>' if safe
        else escape(company))
recent = f"{name} · {stamp_html(day)}" if company else stamp_html(day)

html = Path("site/index.html").read_text()
html = (html.replace("<!--checked-time-->", stamp_html(checked))
        .replace("<!--latest-recall-date-->", stamp_html(day))
        .replace("<!--latest-recall-->", recent))
Path("_site/index.html").write_text(html)
PYBUILD
node site/build-graph-placeholder.mjs "$OUT"
cp data/fda/distribution.json "$OUT/data/"
node site/build-state-map.mjs "$OUT/data/us-states.json"
cp pipeline/load_params.json pipeline/load.cypher pipeline/queries.cypher "$OUT/data/"
cp -R site/node_modules/@relate/relate-wasm "$OUT/vendor/relate"
rm -f "$OUT/vendor/relate/package.json" "$OUT/vendor/relate/README.md"
# Barcode decoder, loaded only when someone scans.
Z=site/node_modules/zxing-wasm
mkdir -p "$OUT/vendor/zxing/es/reader"
cp "$Z/dist/es/reader/index.js" "$OUT/vendor/zxing/es/reader/"
cp "$Z/dist/es/share.js" "$OUT/vendor/zxing/es/"
cp "$Z/dist/reader/zxing_reader.wasm" "$Z/LICENSE" "$OUT/vendor/zxing/"
# Publish the notices for the software and map data served by Pages.
cp -R site/licenses "$OUT/licenses"
cp LICENSE "$OUT/licenses/same-batch-MIT.txt"
cp "$Z/LICENSE" "$OUT/licenses/zxing-wasm-MIT.txt"
cp site/node_modules/us-atlas/LICENSE "$OUT/licenses/us-atlas-ISC.txt"
# Data version: the worker reloads the browser store only when this changes.
cat pipeline/load_params.json pipeline/load.cypher | shasum -a 256 | cut -c1-16 > "$OUT/data/version.txt"
touch "$OUT/.nojekyll"
echo "built $OUT: $(du -sh "$OUT" | cut -f1)"
