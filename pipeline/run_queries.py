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
    {"store": '"H-E-B"', "asOf": '"2026-08-31"'},
    {},
    {"q": '"cilantro dressing"'},
    {"cascade": '"jif-peanut-butter-2022"'},
]
# Node counts must match what build_params.py expects.
exp = json.load(open(os.path.join(ROOT, "pipeline", "load_params.json")))["expected"]
r = subprocess.run(["relate", "query", "--database", DB, "--read-only", "--mode", "jsonl",
                    "MATCH (n) UNWIND labels(n) AS l RETURN l, count(*) AS n"], capture_output=True, text=True)
got = {d["l"]: d["n"] for d in (json.loads(l) for l in r.stdout.splitlines() if l.strip())} if r.returncode == 0 else {}
bad = int(got != exp)
print(f"== counts {'ok' if not bad else 'MISMATCH'}: {got}" + ("" if not bad else f" expected {exp}"))
for i, (q, ps) in enumerate(zip(stmts, PARAMS), 1):
    cmd = ["relate", "query", "--database", DB, "--read-only", "--mode", "jsonl", "--max-rows", "0"]
    for k, v in ps.items():
        cmd += ["--param", f"{k}={v}"]
    r = subprocess.run(cmd + [q], capture_output=True, text=True)
    rows = [l for l in r.stdout.splitlines() if l.strip()]
    print(f"== Q{i}  exit={r.returncode} rows={len(rows)}")
    print("\n".join(rows) or r.stderr.strip())
    bad += r.returncode != 0 or not rows
sys.exit(1 if bad else 0)
