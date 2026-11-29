"""Regression cases for unavailable FDA archive pages and missing recall dates."""
import io
import json
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import fetch_openfda
import parse_fda


class RefreshTests(TestCase):
    def test_archive_records_survive_missing_and_empty_pages(self):
        saved = [
            {"id": cid, "archived": True, "current_as_of": None,
             "rows": [{"announced": "2016-04-23"}]}
            for cid in ("empty", "omitted")
        ]
        with TemporaryDirectory() as directory:
            cache = Path(directory)
            output = cache / "cascades.json"
            output.write_text(json.dumps({"cascades": saved}))
            (cache / "_manifest.json").write_text(json.dumps({"index": "index", "pages": [
                {"file": "empty.html", "url": "https://archive.example/empty", "archived": True},
            ]}))
            (cache / "empty.html").write_text("<title>Temporarily unavailable</title>")

            with patch.multiple(parse_fda, CACHE=cache, OUT=output, META=cache / "missing"), \
                    redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()) as warnings:
                parse_fda.main()

            self.assertEqual(json.loads(output.read_text())["cascades"], saved)
            self.assertIn("empty: archived page has no recall rows", warnings.getvalue())

    def test_missing_anchor_keeps_explicit_events_and_continues(self):
        cascades = [
            {"id": "undated", "openfda": {"names_supplier": ["Skip me"]},
             "rows": [{"enforcement_url": "https://example.org/?Event=123"}]},
            {"id": "dated", "openfda": {"names_supplier": ["Supplier"]},
             "rows": [{"announced": "2026-07-22"}]},
        ]
        with TemporaryDirectory() as directory:
            source = Path(directory) / "cascades.json"
            output = Path(directory) / "enforcement.json"
            source.write_text(json.dumps({"cascades": cascades}))
            with patch.multiple(fetch_openfda, CASCADES=source, OUT=output), \
                    patch.object(fetch_openfda, "search", side_effect=[
                        [{"recall_number": "F-001", "event_id": "123"}], [],
                    ]) as search, redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()) as warnings:
                fetch_openfda.main()

            self.assertEqual([call.args[0] for call in search.call_args_list], [
                "event_id:123",
                'reason_for_recall:"Supplier"+AND+recall_initiation_date:[20260708+TO+20261219]',
            ])
            self.assertIn("undated: no recall date", warnings.getvalue())
            record, = json.loads(output.read_text())["records"]
            self.assertEqual(record["cascades"][0]["status"], "documented")
