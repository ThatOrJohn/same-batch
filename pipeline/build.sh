#!/usr/bin/env bash
# Full pipeline: fetch FDA pages + openFDA, parse, build load params, build ./graph.rl, run the queries.
# Usage: pipeline/build.sh            (fetch fresh data, keep committed archive records)
#        pipeline/build.sh --offline  (reuse data/cache and the committed openFDA pull)
# Needs python3 and relate on PATH. No API keys.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--offline" ]; then
  python3 -I pipeline/fetch_fda.py
fi
python3 -I pipeline/parse_fda.py
if [ "${1:-}" != "--offline" ]; then
  python3 -I pipeline/fetch_packages.py
  python3 -I pipeline/fetch_openfda.py
fi
python3 -I pipeline/build_params.py
python3 -I pipeline/diff_seed.py > data/seed_diff.txt
DB=${DB:-./graph.rl}
rm -rf "$DB"
relate query --database "$DB" --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher > /dev/null
python3 -I pipeline/run_queries.py "$DB"
# Record completion only after a fresh pull passes every graph check.
if [ "${1:-}" != "--offline" ]; then
  date -u '+%Y-%m-%dT%H:%M:%SZ' > data/last-sync.txt.tmp
  mv data/last-sync.txt.tmp data/last-sync.txt
fi
