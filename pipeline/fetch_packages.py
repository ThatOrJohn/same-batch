"""Fetch package evidence from linked notices. --cascade ID also collects unreviewed sources for review."""
import argparse
import hashlib
import json
import os
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
import time
from tempfile import NamedTemporaryFile
from urllib.parse import urljoin, urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from fda_html import tables
from fetch_fda import get_bytes

DATA = HERE.parent / "data"
CACHE = DATA / "cache" / "notices"
OUTPUT = DATA / "fda" / "package_tables.json"


def save(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Publish only a complete file, even when two reviewers refresh concurrently.
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(content)
    os.replace(f.name, path)


def cache_path(url, suffix):
    return CACHE / (hashlib.sha256(url.encode()).hexdigest() + suffix)


class Attachments(HTMLParser):
    def __init__(self, url):
        super().__init__()
        self.url = url
        self.links = set()

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag != "a" or not href:
            return
        url = urljoin(self.url, href)
        parts = urlsplit(url)
        path = parts.path.lower().rstrip("/")
        if parts.scheme == "https" and parts.hostname in {"www.fda.gov", "wayback.archive-it.org"}:
            if path.endswith(".pdf") or re.search(r"/media/\d+/download$", path):
                self.links.add(url)


def table_packages(html, layout):
    fields = {
        "walmart_slices": ["product description", "upc/plu", "av. unit weight", "date codes"],
        "ukrops_salad": ["item", "net weight", "package sell-by date"],
    }[layout]
    matches = []
    for table in tables(html):
        rows = [[" ".join(cell["text"].split()) for cell in row] for row in table["rows"]]
        if rows and [s.lower() for s in rows[0]][:len(fields)] == fields:
            matches.append(rows[1:])
    if len(matches) != 1 or not matches[0]:
        raise ValueError(f"Expected one populated {layout} table; review the notice")
    packages = []
    for row in matches[0]:
        if len(row) < len(fields) or not all(row[:len(fields)]):
            raise ValueError(f"Incomplete {layout} row: {row}")
        if layout == "walmart_slices":
            item, code, size, dates = row[:4]
            if item.casefold() != "marketside fresh cut cucumber slices" or not code.isascii() or not code.isdigit():
                raise ValueError(f"Review new Walmart item: {row}")
            pkg = dict(item=item, code=code, code_type="UPC/PLU", size=size, date_codes=dates)
        else:
            item, size, dates = row[:3]
            if item.casefold() not in {"marinated cucumber salad", "marinated cucumber salad bulk"}:
                raise ValueError(f"Review new Ukrop's item: {row}")
            pkg = dict(item=item, size=size, date_codes=f"Sell by {dates}")
        packages.append(pkg)
    return packages


def fetch_notice(url, spec, discover):
    raw = get_bytes(url)
    if b"<html" not in raw.lower():
        raise ValueError(f"Expected an HTML notice at {url}")
    save(cache_path(url, ".html"), raw)
    html = raw.decode("utf-8", "replace")
    links = Attachments(url)
    links.feed(html)
    expected = spec.get("attachment")
    if expected and not any(u.split("?")[0] == expected for u in links.links):
        raise ValueError(f"Reviewed attachment is no longer linked from {url}")
    candidates = links.links if discover else {u for u in links.links if u.split("?")[0] == expected}
    for attachment in sorted(candidates):
        pdf = get_bytes(attachment)
        if pdf.startswith(b"%PDF-"):
            path = cache_path(attachment.split("?")[0], ".pdf")
            save(path, pdf)
            print(f"  {path.name}  {attachment}")
        elif expected and attachment.split("?")[0] == expected:
            raise ValueError(f"Expected PDF at {attachment}")
    return table_packages(html, spec["table"]) if "table" in spec else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cascade", help="download a cascade's notices and FDA PDF links for review")
    args = parser.parse_args()
    specs = json.loads((HERE / "packages.json").read_text())["notices"]
    cascades = json.loads((DATA / "fda" / "cascades.json").read_text())["cascades"]
    urls = {r["notice_url"] for c in cascades if not args.cascade or c["id"] == args.cascade
            for r in c["rows"] if r.get("notice_url")}
    if not args.cascade:
        missing = specs.keys() - urls
        if missing:
            raise ValueError(f"Reviewed notices missing from cascade tables: {sorted(missing)}")
        urls = specs.keys()
    if not urls:
        parser.error("No linked notices for this cascade")
    extracts = {}
    failures = []
    for url in sorted(urls):
        print(f"{cache_path(url, '.html').name}  {url}", flush=True)
        try:
            rows = fetch_notice(url, specs.get(url, {}), bool(args.cascade))
            if rows is not None:
                extracts[url] = rows
        except (ValueError, RuntimeError) as exc:
            failures.append(f"{url}: {exc}")
        time.sleep(1)
    if failures:
        sys.exit("\n".join(failures))
    if not args.cascade:
        save(OUTPUT, (json.dumps(extracts, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode())


if __name__ == "__main__":
    main()
