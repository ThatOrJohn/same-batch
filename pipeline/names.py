"""Name keys for matching the same firm or brand across pages.

A key lowercases, folds accents and punctuation, and drops legal suffixes and
"dba ..." tails, so "Caito Foods, LLC" and "Caito Foods LLC" share one key.
It never merges different spellings beyond that (e.g. "HEB" vs "H-E-B" stay
apart unless ALIASES says so, with a reason).
"""
import re
import unicodedata

SUFFIXES = r"(?:inc|incorporated|llc|l l c|lp|ltd|co|company|corp|corporation|sa de cv|s a de c v)"
ALIASES = {  # key -> canonical key, each documented
    "heb": "h e b",  # FDA table writes "HEB" for the H-E-B store brand (Fresh Creative Foods row, 2024)
}


def key(name):
    if not name:
        return None
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)", " ", s)          # parentheticals: "(Anchorage, Alaska)"
    s = re.split(r"\bdba\b|\bd/b/a\b", s)[0]  # "Sofia Produce, LLC dba TruFresh" -> "sofia produce"
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    s = re.sub(rf"^(the )", "", s)
    for _ in range(2):
        s = re.sub(rf"\s+{SUFFIXES}$", "", s).strip()
    return ALIASES.get(s, s) or None
