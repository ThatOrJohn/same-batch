"""Minimal stdlib HTML helpers for FDA pages: tables (cell text + links), title, intro."""
import html as htmllib
import re
from html.parser import HTMLParser


class _Tables(HTMLParser):
    """Collect every <table> as rows of cells; each cell = {text, links:[{href, text, title}]}."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self._stack = [], []
        self._row = self._cell = self._a = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "table":
            self._stack.append({"summary": a.get("summary", ""), "rows": []})
        elif not self._stack:
            return
        elif tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = {"text": [], "links": [], "th": tag == "th"}
        elif tag == "a" and self._cell is not None and a.get("href"):
            self._a = [a["href"], [], a.get("title", "")]
        elif tag in ("br", "p", "li", "div") and self._cell is not None:
            self._cell["text"].append("\n")

    def handle_endtag(self, tag):
        if not self._stack:
            return
        if tag == "a" and self._a is not None and self._cell is not None:
            self._cell["links"].append({"href": self._a[0], "text": _clean("".join(self._a[1])),
                                        "title": _clean(self._a[2])})
            self._a = None
        elif tag in ("td", "th") and self._cell is not None and self._row is not None:
            c = self._cell
            self._row.append({"text": _clean("".join(c["text"]), keep_lines=True),
                              "links": c["links"], "th": c["th"]})
            self._cell = None
        elif tag == "tr" and self._row is not None:
            if self._row:
                self._stack[-1]["rows"].append(self._row)
            self._row = None
        elif tag == "table":
            self.tables.append(self._stack.pop())

    def handle_data(self, data):
        if self._cell is not None:
            self._cell["text"].append(data)
        if self._a is not None:
            self._a[1].append(data)


def _clean(s, keep_lines=False):
    s = s.replace("\xa0", " ").replace("’", "'").replace("‘", "'")
    if keep_lines:
        lines = [" ".join(l.split()) for l in s.split("\n")]
        return "\n".join(l for l in lines if l)
    return " ".join(s.split())


def tables(html):
    p = _Tables()
    p.feed(html)
    return p.tables


def title(html):
    m = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S)
    return _clean(htmllib.unescape(re.sub(r"<[^>]+>", "", m.group(1)))) if m else None


def current_as_of(html):
    m = re.search(r"Content current as of:.*?<time datetime=\"(\d{4}-\d{2}-\d{2})", html, re.S)
    return m.group(1) if m else None


def paragraphs(html, limit=8):
    """Plain text of the first <p> blocks of the main article, before the first table."""
    start = html.find("<article")
    body = html[start if start >= 0 else 0:]
    t = body.find("<table")
    body = body[: t if t >= 0 else len(body)]
    out = []
    for m in re.finditer(r"<p[^>]*>(.*?)</p>", body, re.S):
        txt = _clean(htmllib.unescape(re.sub(r"<[^>]+>", "", m.group(1))))
        if len(txt) > 40:
            out.append(txt)
        if len(out) >= limit:
            break
    return out
