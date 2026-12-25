import unittest

from highlight_review import section_identity, attach_review
from review_queue import queue_page, review_queue


class ChangeTest(unittest.TestCase):
    def setUp(self):
        self.book = {"id": "test", "metadata": {"displayTitle": "<book>"}, "sections": [
            {"title": key, "highlights": [key], "references": [0], "chapterSynthesis": "摘要"}
            for key in ("a", "b", "c")]}
        self.ss = self.book["sections"]
        attach_review([self.book])
        self.records = {str(i): {"identity": section_identity(s)} for i, s in enumerate(self.ss)}
        self.records["1"]["related"] = {"0": self.records["0"]["identity"]}

    def queue(self):
        return review_queue([self.book], {"test": self.records}, {})

    def test_dependency(self):
        self.assertFalse(self.queue())
        self.ss[0]["syncedHighlights"] = ["added"]
        attach_review([self.book])
        rows = self.queue()
        self.assertEqual([r["chapter"] for r in rows], [0, 1])
        self.assertEqual(rows[1]["related"], [0])
        self.assertTrue(rows[0]["retained"])
        self.assertEqual(rows[0]["own"], 2)
        self.assertEqual(rows, self.queue())
        page = queue_page([self.book], rows)
        self.assertNotIn("<book>", page)
        self.assertIn("index.html#book/test/chapter/0", page)

    def test_replaced_popular_and_new(self):
        self.ss[2]["popularHighlights"] = [{"text": "changed", "count": 10}]
        del self.ss[2]["chapterSynthesis"]
        attach_review([self.book])
        self.assertEqual(len(self.queue()), 1)
        self.assertFalse(self.queue()[0]["retained"])
        self.assertIn("新章節待整理",review_queue([self.book], {}, {})[0]["reasons"])
