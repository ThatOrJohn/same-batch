"""Pull openFDA food enforcement records that relate to each cascade.

Writes data/openfda/enforcement.json (committed, diffable). No API key needed
(openFDA allows 240 requests/min and 1,000/day without one; this script makes ~60).

How a record is tied to a cascade (each match records its basis):
  documented  the FDA cascade table links the record's enforcement event, or
              reason_for_recall names the root supplier (openfda.names_supplier in
              cascade_meta.json) and recall_initiation_date falls in the window
  suspected   reason_for_recall names only the ingredient (openfda.ingredient) in the window
Window: 14 days before the root date to 150 days after (earliest table row if no root date).
Short enough that the 2024 and 2025 cucumber cascades don't overlap.
Usage: python3 -I pipeline/fetch_openfda.py
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CASCADES = os.path.join(ROOT, "data", "fda", "cascades.json")
OUT = os.path.join(ROOT, "data", "openfda", "enforcement.json")
API = "https://api.fda.gov/food/enforcement.json"
UA = "same-batch-pipeline/0.1 (+https://github.com/ThatOrJohn/same-batch)"
KEEP = ["recall_number", "event_id", "recalling_firm", "product_description", "code_info", "more_code_info",
        "reason_for_recall", "classification", "status", "voluntary_mandated", "distribution_pattern",
        "product_quantity", "recall_initiation_date", "center_classification_date", "report_date",
        "termination_date", "city", "state", "country"]
calls = 0


def search(q):
    """All records for an openFDA search string (paged). [] when nothing matches."""
    global calls
    out, skip = [], 0
    while True:
        url = f"{API}?search={urllib.parse.quote(q, safe=':+')}&limit=1000&skip={skip}"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        calls += 1
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:  # openFDA answers 404 NOT_FOUND for zero matches
                return out
            raise RuntimeError(f"{q}: HTTP {e.code} {e.read()[:200]!r}") from e
        out += d["results"]
        skip += len(d["results"])
        time.sleep(0.3)
        if skip >= d["meta"]["results"]["total"] or not d["results"]:
            return out


def iso(d8):
    return f"{d8[:4]}-{d8[4:6]}-{d8[6:]}" if d8 and len(d8) == 8 else None


def phrase(term):
    return '"' + "+".join(term.split()) + '"'


def main():
    with open(CASCADES, encoding="utf-8") as source:
        data = json.load(source)
    records, matches = {}, {}

    def add(rec, cid, status, basis):
        rn = rec["recall_number"]
        records.setdefault(rn, {k: rec.get(k) for k in KEEP if rec.get(k) not in (None, "")})
        m = matches.setdefault(rn, {})
        old = m.get(cid)
        if not old or (old["status"] == "suspected" and status == "documented"):
            m[cid] = {"cascade": cid, "status": status, "basis": basis}

    for c in data["cascades"]:
        cfg = c.get("openfda", {})
        events = sorted({m.group(1) for r in c["rows"] for m in [re.search(r"Event=(\d+)", r.get("enforcement_url", ""))] if m})
        for ev in events:
            for rec in search(f"event_id:{ev}"):
                add(rec, c["id"], "documented", f"FDA cascade table links enforcement event {ev}")
        anchor = c.get("root_date") or min((r["announced"] for r in c["rows"] if r.get("announced")), default=None)
        if anchor is None:
            print(f"Warning: {c['id']}: no recall date. Skipping date-window searches.", file=sys.stderr)
            continue
        anchor_date = date.fromisoformat(anchor)
        lo = (anchor_date - timedelta(days=14)).strftime("%Y%m%d")
        hi = (anchor_date + timedelta(days=150)).strftime("%Y%m%d")
        window = f"recall_initiation_date:[{lo}+TO+{hi}]"
        for term in cfg.get("names_supplier", []):
            for rec in search(f"reason_for_recall:{phrase(term)}+AND+{window}"):
                add(rec, c["id"], "documented", f"reason_for_recall names '{term}'")
        for term in cfg.get("ingredient", []):
            for rec in search(f"reason_for_recall:{phrase(term)}+AND+{window}"):
                add(rec, c["id"], "suspected", f"reason_for_recall mentions '{term}' within {iso(lo)}..{iso(hi)}")
        n = sum(1 for m in matches.values() if c["id"] in m)
        print(f"{c['id']:30} events={len(events):2} records={n}")

    out = []
    for rn in sorted(records):
        r = records[rn]
        for k in ("recall_initiation_date", "center_classification_date", "report_date", "termination_date"):
            if r.get(k):
                r[k] = iso(r[k])
        r["cascades"] = sorted(matches[rn].values(), key=lambda m: m["cascade"])
        out.append(r)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as output:
        json.dump({"source": API, "records": out}, output, indent=1, ensure_ascii=False)
    print(f"{len(out)} records, {calls} API calls -> {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
