import hashlib
import unittest

from contrasts import resolve_line


class EvidenceTest(unittest.TestCase):
    def setUp(self):
        self.section = {"title": "第一章", "highlights": ["原句"],
                        "syncedHighlights": ["補充"], "popularHighlights": [{"text": "原句"}]}
        self.book = {"id": "test", "sections": [self.section]}
        self.key = hashlib.sha256("第一章\n原句".encode()).hexdigest()[:24]

    def test_sync_moves_both_types(self):
        self.section["highlights"].insert(0, "新增")
        self.section["popularHighlights"].insert(0, {"text": "新增"})
        self.book["sections"].insert(0, {"title": "序", "highlights": ["原句"]})
        for kind in ("highlight", "popular"):
            ref, text, heading = resolve_line(self.book, kind, [0, 0, self.key])
            self.assertEqual(ref, dict(chapter=1, index=1, kind=kind))
            self.assertEqual(text, "原句")
            self.assertEqual(heading["title"], "第一章")

    def test_ambiguous_or_other_kind(self):
        self.section["highlights"] = ["替換", "原句", "原句"]
        with self.assertRaisesRegex(ValueError, "2 matches"):
            resolve_line(self.book, "highlight", [0, 0, self.key])
        self.section["highlights"] = []
        with self.assertRaisesRegex(ValueError, "0 matches"):
            resolve_line(self.book, "highlight", [0, 0, self.key])

    def test_synced_highlight(self):
        key = hashlib.sha256("第一章\n補充".encode()).hexdigest()[:24]
        ref, text, _ = resolve_line(self.book, "highlight", [0, 0, key])
        self.assertEqual((ref["index"], text), (1, "補充"))
