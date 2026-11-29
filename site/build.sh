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
from collections import Counter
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

# Count the dated Recall nodes from the same records that populate the graph.
recalls = json.loads(Path("pipeline/load_params.json").read_text())["recalls"]
dates = [r["announced"] for r in recalls if r.get("announced")]
years = Counter(int(date[:4]) for date in dates)
coverage_title = "Recall notices by year"
bars = []
date_range = "No dated notices"
if years:
    date_range = f"{stamp_html(min(dates))} – {stamp_html(max(dates))}"
    first, last = min(years), max(years)
    # Use calendar-aligned intervals (1, 2, 5, 10, 20, 50, …), capped at 12 bars.
    scale = 1
    while last // (5 * scale) - first // (5 * scale) + 1 > 12:
        scale *= 10
    width = next(w for w in (scale, 2 * scale, 5 * scale) if last // w - first // w + 1 <= 12)
    if width > 1:
        coverage_title = f"Recall notices · {width}-year intervals"
    bins = Counter()
    for year, count in years.items():
        bins[year // width * width] += count
    peak = max(bins.values())
    for start in range(first // width * width, last + 1, width):
        count = bins[start]
        lo, hi = max(first, start), min(last, start + width - 1)
        period = str(lo) if lo == hi else f"{lo}–{hi}"
        label = f"{period} · {count} {'notice' if count == 1 else 'notices'}"
        bars.append(f'<button type="button" class="coverage-bin" aria-label="{label}" '
                    f'style="--height:{100 * count / peak:.2f}%">'
                    f'<span class="coverage-tip" aria-hidden="true">{label}</span></button>')

html = Path("site/index.html").read_text()
html = (html.replace("<!--checked-time-->", stamp_html(checked))
        .replace("<!--coverage-title-->", coverage_title)
        .replace("<!--coverage-bars-->", "".join(bars))
        .replace("<!--coverage-range-->", date_range)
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
