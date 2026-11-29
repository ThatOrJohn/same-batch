"""Run the six demo queries in pipeline/queries.cypher against ./graph.rl, read-only.

Usage: python3 pipeline/run_queries.py [path/to/graph.rl]
Exits non-zero if any query fails or returns no rows.
"""
import json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "graph.rl")
src = "\n".join(l for l in open(os.path.join(ROOT, "pipeline", "queries.cypher"))
                if not l.lstrip().startswith("//"))
stmts = [" ".join(s.split()) for s in src.split(";") if s.strip()]
assert len(stmts) == 6, len(stmts)

# --param values are parsed as JSON: strings that look like numbers/dates must be quoted.
PARAMS = [
    {"a": '"Chicken Enchiladas Verde"', "b": '"Poblano Caesar Dressing"'},
    {"cascade": '"rizo-lopez-2024"'},
    {"store": '"H-E-B"', "from": '"2026-02-28"', "through": '"2026-08-31"'},
    {},
    {"q": '"cilantro dressing"'},
    {"cascade": '"jif-peanut-butter-2022"'},
]
# Node counts must match what build_params.py expects.
seed = json.load(open(os.path.join(ROOT, "pipeline", "load_params.json")))
exp = seed["expected"]
r = subprocess.run(["relate", "query", "--database", DB, "--read-only", "--mode", "jsonl",
                    "MATCH (n) UNWIND labels(n) AS l RETURN l, count(*) AS n"], capture_output=True, text=True)
got = {d["l"]: d["n"] for d in (json.loads(l) for l in r.stdout.splitlines() if l.strip())} if r.returncode == 0 else {}
bad = int(got != exp)
print(f"== counts {'ok' if not bad else 'MISMATCH'}: {got}" + ("" if not bad else f" expected {exp}"))
def query(q, params):
    cmd = ["relate", "query", "--database", DB, "--read-only", "--mode", "jsonl", "--max-rows", "0"]
    for k, v in params.items():
        cmd += ["--param", f"{k}={v}"]
    return subprocess.run(cmd + [q], capture_output=True, text=True)


for i, (q, ps) in enumerate(zip(stmts, PARAMS), 1):
    r = query(q, ps)
    rows = [l for l in r.stdout.splitlines() if l.strip()]
    print(f"== Q{i}  exit={r.returncode} rows={len(rows)}")
    print("\n".join(rows) or r.stderr.strip())
    bad += r.returncode != 0 or not rows
# UPC/PLU searches must resolve to the specific package entries in the export,
# including every notice that reused that code and no unrelated product-name hits.
codes = {}
for pkg in seed["packages"]:
    if pkg["code_key"]:
        codes.setdefault(pkg["code_key"], {})[pkg["id"]] = pkg["recall"]
for code, expected_packages in codes.items():
    r = query(stmts[4], {"q": json.dumps(code)})
    rows = [json.loads(row) for row in r.stdout.splitlines()] if r.returncode == 0 else []
    found = {row["package_id"]: row["recall_id"] for row in rows}
    if found != expected_packages or any(row["matched_fields"] != ["package code"] for row in rows):
        print(f"Package lookup mismatch for {code}: {found} expected {expected_packages} with exact code matches",
              file=sys.stderr)
        bad += 1
print(f"Checked {len(codes)} distinct package identifiers")
sys.exit(1 if bad else 0)
