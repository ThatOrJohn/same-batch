"""Parse cached FDA major-recall pages into data/fda/cascades.json (committed, diffable).

Input:  data/cache/fda/*.html from fetch_fda.py, saved archive records, plus pipeline/cascade_meta.json
        (hand-curated per cascade: id, root firm, hazard, root date, each with the
        sentence it came from).
Output: one record per cascade with every downstream table row, normalized.
Row fields copy what the page says. Anything derived carries a *_basis field.
Usage: python3 -I pipeline/parse_fda.py
"""
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urljoin

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fda_html as F  # noqa: E402
import names  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache", "fda")
OUT = os.path.join(ROOT, "data", "fda", "cascades.json")
META = os.path.join(ROOT, "pipeline", "cascade_meta.json")

COLS = [  # header prefix -> field (first match wins)
    ("company announcement date", "date"), ("date", "date"),
    ("brand", "brand"), ("title", "title"), ("recall/press release", "press"), ("recall", "title"),
    ("product description", "product"), ("product type", "product_type"),
    ("recall reason", "reason"), ("company name", "company"), ("fda enforcement report", "enforcement"),
]
VERBS = (r"(?:Voluntarily|Recalls?|Recalling|Recalled|Issues?|Announces?|Expands?|Initiates?|Notifies|"
         r"Conducts?|is recalling|is expanding|are being recalled|recall of)\b")
NOT_FIRMS = {"voluntary", "food", "updated", "none"}


def norm_date(s):
    """ISO date and how it was read; ('', None) if unreadable."""
    s = s.strip().replace("Sept.", "Sep.").replace(".", "")
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/0(\d{2})", s)  # FDA typo seen: "02/12/024"
    if m:
        return f"20{m[3]}-{int(m[1]):02d}-{int(m[2]):02d}", "corrected 3-digit year typo"
    for fmt in ("%m/%d/%Y", "%B %d, %Y", "%b %d, %Y", "%b %d %Y", "%B %d %Y"):
        try:
            return datetime.strptime(s, fmt).date().isoformat(), None
        except ValueError:
            pass
    return None, None


LEGAL = re.compile(r"^(inc|llc|l\.l\.c|lp|ltd|co|corp)\.?$", re.I)


def split_list(s):
    """Split a cell on commas/semicolons/lines, re-attaching legal suffixes ("X, LLC")."""
    out = []
    for x in re.split(r"[,;\n]", s or ""):
        x = re.sub(r"^(?:and|&)\s+", "", x.strip(" ."), flags=re.I)  # "a, b, and c"
        if not x:
            continue
        if LEGAL.match(x) and out:
            out[-1] += ", " + x
        else:
            out.append(x)
    return out


def split_brands(s):
    """Brands as listed. 'No Brand' -> []; trailing 'and more' trimmed (kept in brand_text)."""
    out = []
    for b in split_list(s):
        b = re.sub(r"\s+and more$", "", b, flags=re.I).strip()
        if b and b.lower() not in ("no brand", "none", "n/a"):
            out.append(b)
    return out


def company_from_title(t):
    """Best guess at the recalling firm from a notice title. Unverified: callers tag it."""
    t = re.sub(r"^\s*Updated\s*[:\-–]\s*", "", t or "", flags=re.I)
    t = re.sub(r"^\d{3}-\d{4}\s+", "", t)  # USDA FSIS release numbers, e.g. "092-2018 "
    m = re.match(rf"(.+?)\s+{VERBS}", t, re.I)
    g = m.group(1).strip(" ,") if m else None
    return g if g and g.lower() not in NOT_FIRMS and len(g) <= 80 else None


def map_header(cells):
    out = []
    for c in cells:
        h = " ".join(c["text"].lower().split())
        out.append(next((f for p, f in COLS if h.startswith(p)), None))
    return out


def parse_page(html, url, meta):
    t1 = F.title(html)
    if not t1 or t1 == "U.S. Food and Drug Administration":  # archived pages: generic h1
        m = re.search(r"<title>(.*?)</title>", html, re.S)
        t1 = " ".join(m.group(1).split()).removesuffix(" | FDA") if m else t1
    page = {"source": url, "title": t1, "current_as_of": F.current_as_of(html), "tables": 0, "rows": []}
    base = re.sub(r"^(https://wayback\.archive-it\.org/\d+/\d+/).*", r"\1", url) if "archive-it" in url else url
    for t in F.tables(html):
        fields = map_header(t["rows"][0])
        if "date" not in fields:
            continue
        page["tables"] += 1
        page["columns"] = [c["text"].replace("\n", " ") for c in t["rows"][0]]
        for cells in t["rows"][1:]:
            cell = {f: c for f, c in zip(fields, cells) if f}
            text = lambda f: (cell.get(f) or {}).get("text", "").replace("\n", ", ") or None  # noqa: E731
            if not any(c["text"] or c["links"] for c in cells):
                continue  # blank spacer row
            raw_date = text("date") or ""
            iso, how = norm_date(raw_date)
            row = {"announced": iso, "announced_raw": raw_date, "announced_basis": how}
            # The notice link: brand cell (modern), title cell (older), or press-release cell.
            for f in ("brand", "title", "press"):
                links = (cell.get(f) or {}).get("links", [])
                if links:
                    l = links[0]
                    row["notice_url"] = urljoin(base, l["href"]) if not l["href"].startswith("http") else l["href"]
                    row["notice_title"] = l["title"] or l["text"] or None
                    break
            brand_field = "title" if meta.get("title_is_brand") else "brand"
            row["brands"] = split_brands((cell.get(brand_field) or {}).get("text"))
            row["brand_text"] = text(brand_field)
            if "title" in cell and brand_field != "title":
                row["title"] = text("title")
            if "press" in cell:
                row["title"] = row.get("title") or text("title")
            row["product_text"] = text("product")
            row["products"] = split_list((cell.get("product") or {}).get("text"))
            company = text("company")
            if company and company.lower() not in ("none", "n/a"):
                row["company"], row["company_basis"] = company, "table"
            else:
                guess = company_from_title(row.get("title") or row.get("notice_title"))
                row["company"], row["company_basis"] = (guess, "guessed from notice title") if guess else (None, None)
            enf = (cell.get("enforcement") or {}).get("links", [])
            row["enforcement_url"] = enf[0]["href"] if enf else None
            for f in ("product_type", "reason"):
                if text(f):
                    row[f] = text(f)
            if not row["announced"]:
                row["problems"] = [f"unparsed date {raw_date!r}"]
            page["rows"].append({k: v for k, v in row.items() if v not in (None, [], "")})
    page["rows"].sort(key=lambda r: (r.get("announced") or "", r.get("company") or "", r.get("notice_url") or ""))
    return page


def main():
    cache = Path(CACHE)
    output = Path(OUT)
    manifest = json.loads((cache / "_manifest.json").read_text(encoding="utf-8"))
    meta_all = json.loads(Path(META).read_text(encoding="utf-8")) if os.path.exists(META) else {}
    previous_archived = {}
    if output.exists():
        previous_archived = {
            c["id"]: c for c in json.loads(output.read_text(encoding="utf-8"))["cascades"]
            if c["archived"] and c["rows"]
        }
    out = []
    for p in manifest["pages"]:
        key = p["file"][:-5]
        meta = meta_all.get(key, {})
        cid = meta.get("id", key)
        previous = previous_archived.pop(cid, None)
        page = parse_page((cache / p["file"]).read_text(encoding="utf-8"), p["url"], meta)
        if p["archived"] and not page["rows"]:
            if previous is None:
                raise ValueError(f"{cid}: archived page has no recall rows and no saved records")
            print(f"Warning: {cid}: archived page has no recall rows. Using saved records.", file=sys.stderr)
            out.append(previous)
            continue
        rec = {"id": cid, "archived": p["archived"],
               **{k: meta[k] for k in ("label", "root", "hazard", "root_date", "root_basis", "notes", "openfda") if meta.get(k)},
               **page}
        if not page["tables"]:
            rec["problems"] = ["no recall table found"]
        root_keys = {names.key(r) for r in meta.get("root", [])}
        for r in page["rows"]:
            if names.key(r.get("company")) in root_keys:
                r["root_firm"] = True
        if meta and not meta.get("root_date"):
            dated = [r for r in page["rows"] if r.get("root_firm") and r.get("announced")]
            if dated:
                rec["root_date"] = dated[0]["announced"]
                rec["root_date_basis"] = f"earliest table row from a root firm ({dated[0]['company']})"
            else:
                rec["root_date_basis"] = "not stated on page; no table row from a root firm"
        out.append(rec)
    if previous_archived:
        print(f"Using saved archive records for {', '.join(sorted(previous_archived))}")
        out.extend(previous_archived.values())
    out.sort(key=lambda c: c["id"])
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({"index": manifest["index"], "cascades": out},
                                 indent=1, ensure_ascii=False), encoding="utf-8")
    for c in out:
        bad = sum(1 for r in c["rows"] if r.get("problems"))
        nc = sum(1 for r in c["rows"] if not r.get("company"))
        print(f"{c['id'][:30]:30} root_date={c.get('root_date')} rows={len(c['rows']):3} no_company={nc:2} bad_dates={bad} as_of={c['current_as_of']}")
    print(f"{len(out)} cascades, {sum(len(c['rows']) for c in out)} rows -> {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
