import hashlib
import unittest

from contrasts import resolve_line
from build import checked_sources, checked_variants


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

    def test_additional_evidence_is_bound_to_claim_and_source(self):
        claim = {"論點": "觀點文字"}
        key = hashlib.sha256("觀點文字\nhighlight\n第一章\n原句".encode()).hexdigest()[:24]
        sources = {"論點": [0, "highlight", 0, key]}
        self.assertEqual(checked_sources(self.book, sources, claim),
                         {"論點": dict(chapter=0, kind="highlight", index=0)})
        for changed in ({}, {"論點": "新觀點"}):
            self.assertEqual(checked_sources(self.book, sources, changed), {})
        other = {"論點": [0, "popular", 0, key]}
        self.assertEqual(checked_sources(self.book, other, claim), {})
        self.section["title"] = "別章"
        self.assertEqual(checked_sources(self.book, sources, claim), {})
        self.section["title"] = "第一章"
        self.section["highlights"][0] = "另一句"
        self.assertEqual(checked_sources(self.book, sources, claim), {})

    def test_continued_passage_requires_checked_offset_and_text(self):
        pointers = {"原文": [0, "popular", 0, self.key],
                    "錯誤章號": [-1, "popular", 0, self.key],
                    "錯誤索引": [0, "popular", -1, self.key],
                    "錯誤來源": [0, "review", 0, self.key]}
        self.assertEqual(checked_sources(self.book, pointers), {
            "原文": dict(chapter=0, index=0, kind="popular")})
        self.section["popularHighlights"].insert(0, {"text": "更新後的句子"})
        self.assertEqual(checked_sources(self.book, pointers), {})

    def test_variant_groups_require_the_original_chapter_and_both_passages(self):
        rows = self.section["popularHighlights"]
        rows.append({"text": "較長的原句"})
        key = hashlib.sha256('["第一章","原句","較長的原句"]'.encode()).hexdigest()[:24]
        group = [[0, 1], key]
        self.assertEqual(checked_variants(self.book, {"0": [group]}), {0: [[0, 1]]})
        rows[1]["count"] = 100
        self.assertEqual(checked_variants(self.book, {"0": [group]}), {0: [[0, 1]]})
        with self.assertRaisesRegex(ValueError, "Invalid popular variants"):
            checked_variants(self.book, {"0": [group, [[1, 2], key]]})
        for bad in ({"-1": [group]}, {"0": [[[-1, 0], key]]}, {"0": [[[0, 2], key]]}):
            self.assertEqual(checked_variants(self.book, bad), {})
        rows.reverse()
        self.assertEqual(checked_variants(self.book, {"0": [group]}), {})
        rows.reverse()
        self.section["title"] = "第二章"
        self.assertEqual(checked_variants(self.book, {"0": [group]}), {})
        self.section["title"] = "第一章"
        rows[1]["text"] = "新句"
        self.assertEqual(checked_variants(self.book, {"0": [group]}), {})
