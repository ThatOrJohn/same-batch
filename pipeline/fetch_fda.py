"""Fetch the FDA Major Product Recalls index and every cascade page it links.

Raw HTML goes to data/cache/fda/ (gitignored); parse_fda.py turns it into data.
Standard library only. Usage: python3 -I pipeline/fetch_fda.py [--archived]
--archived also fetches the four pre-2019 pages that FDA links on archive-it.org.
"""
import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache", "fda")
INDEX = "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/major-product-recalls"
UA = "same-batch-pipeline/0.1 (+https://github.com/ThatOrJohn/same-batch)"


# fda.gov sits behind Akamai bot management, which now and then answers a CI runner with a
# 302 to a challenge URL that returns 403, a 302 to its "abuse-detection-apology" page (which
# itself returns 404), or a bare 401 (no page here needs a login).
# Those blocks last longer than a network blip, so
# wait longer before retrying. A run that is still blocked fails, and the data is not marked as checked.
BLOCKED = {401, 403, 429, 503}


def is_blocked(e):
    # A plain 404 is a missing page; a 404 on the apology page is a block.
    return getattr(e, "code", None) in BLOCKED or "abuse-detection" in (getattr(e, "url", None) or "")


def get_bytes(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # retry, then fail loudly
            if attempt == 2:
                final = getattr(e, "url", url)
                via = f" (redirected to {final})" if final != url else ""
                raise RuntimeError(f"GET {url} failed{via}: {e}") from e
            time.sleep((20, 60)[attempt] if is_blocked(e) else 2 * (attempt + 1))


def get(url):
    return get_bytes(url).decode("utf-8", "replace")


def slug(url):
    return re.sub(r"[^a-z0-9-]", "", url.rstrip("/").rsplit("/", 1)[-1].lower())[:120]


def main():
    archived = "--archived" in sys.argv
    os.makedirs(CACHE, exist_ok=True)
    index = get(INDEX)
    open(os.path.join(CACHE, "_index.html"), "w").write(index)
    urls = sorted({"https://www.fda.gov" + h for h in
                   re.findall(r'href="(/safety/major-product-recalls/[^"#?]+)"', index)})
    if archived:
        urls += sorted(set(re.findall(
            r'href="(https://wayback\.archive-it\.org/7993/\d+/https://www\.fda\.gov/safety/major-product-recalls/[^"]+)"',
            index)))
    manifest = []
    for u in urls:
        html = get(u)
        name = slug(u) + ".html"
        open(os.path.join(CACHE, name), "w").write(html)
        manifest.append({"url": u, "file": name, "archived": "archive-it.org" in u, "bytes": len(html)})
        print(f"{len(html):>7}  {u}")
        time.sleep(2)  # be polite to fda.gov (and less likely to trip its bot manager)
    json.dump({"index": INDEX, "fetched": time.strftime("%Y-%m-%d"), "pages": manifest},
              open(os.path.join(CACHE, "_manifest.json"), "w"), indent=1)
    print(f"{len(manifest)} pages")


if __name__ == "__main__":
    main()
