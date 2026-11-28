"""Regression cases for two notice layouts whose package identity cannot be a UPC."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_packages import Attachments, table_packages


class NoticeTables(unittest.TestCase):
    def test_recurring_code_preserves_cutoff_and_ignores_store_table(self):
        html = """<table><tr><th>Store Number</th></tr><tr><td>34</td></tr></table>
            <table><tr><th>Product Description</th><th>UPC/PLU</th><th>Av. Unit Weight</th>
            <th>Date Codes</th></tr><tr><td>Marketside Fresh Cut<br>Cucumber Slices</td>
            <td>62969</td><td>1.5lbs</td><td>All date codes up to CUTOFF</td></tr></table>"""
        for cutoff in ("12/1/2024", "5/24/2025"):
            row, = table_packages(html.replace("CUTOFF", cutoff), "walmart_slices")
            self.assertEqual((row["code_type"], row["code"], row["date_codes"]),
                             ("UPC/PLU", "62969", "All date codes up to " + cutoff))
        with self.assertRaises(ValueError):
            table_packages(html.replace("Cucumber Slices", "New Product"), "walmart_slices")

    def test_sell_by_without_upc(self):
        html = """<table><tr><th>Item</th><th>Net Weight</th><th>Package Sell-By Date</th></tr>
            <tr><td>Marinated Cucumber Salad Bulk</td><td>5 lbs.</td>
            <td>5/11/25 through 5/26/25</td></tr></table>"""
        row, = table_packages(html, "ukrops_salad")
        self.assertEqual(row["date_codes"], "Sell by 5/11/25 through 5/26/25")
        self.assertNotIn("upc", row)

    def test_pdf_download_with_query(self):
        parser = Attachments("https://www.fda.gov/safety/recall")
        parser.feed('<a href="/media/176078/download?attachment=">here</a>')
        self.assertEqual(parser.links, {"https://www.fda.gov/media/176078/download?attachment="})


if __name__ == "__main__":
    unittest.main()
