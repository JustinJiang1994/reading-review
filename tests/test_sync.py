"""Offline fixtures for incremental previews. No account or network required."""
import hashlib
import unittest

from highlight_review import attach_book_reviews, attach_review, attach_syntheses, section_identity
from sync_weread import merge_selected, pages, preview_rows, remaining, selected_rows


class PreviewTest(unittest.TestCase):
    def setUp(self):
        self.books = [{"id": "b", "metadata": {"displayTitle": "甲", "displayAuthor": "乙"},
                       "sections": [{"highlights": ["已有段落。"]}]}]
        self.notebook = {"sort": 10, "bookId": 1, "noteCount": 2, "reviewCount": 1,
                         "book": {"title": "甲", "author": "乙"}}
        self.text = "新段落"
        self.calls = []
        self.cache = {}

    def api(self, endpoint, **params):
        self.calls.append(endpoint)
        if endpoint == "/user/notebooks":
            return {"books": [self.notebook]}
        if endpoint == "/book/bookmarklist":
            return {"chapters": [{"chapterUid": 3, "title": "第一節"}], "updated": [
                {"bookmarkId": 0, "type": 0}, {"bookmarkId": 1, "markText": "已有段落"},
                {"chapterUid": 3, "bookmarkId": 2, "markText": self.text}]}
        if endpoint == "/review/list/mine":
            return {"reviews": [{"review": {"reviewId": 7, "chapterUid": 3,
                                            "abstract": "原文", "content": "筆記"}}]}
        self.fail(endpoint)

    def preview(self, imported=None, refresh=False):
        return list(preview_rows(self.api, self.books, imported or [], cache=self.cache, refresh=refresh))

    def test_repeat_and_select(self):
        plan = self.preview()
        self.assertEqual([r["type"] for r in plan[0]["items"]], ["highlight", "thought"])
        selected = list(selected_rows(plan, [], ["1:highlight:2"]))
        imported = merge_selected([], selected)
        self.calls.clear()
        again = self.preview(imported)
        self.assertEqual(self.calls, ["/user/notebooks"])
        self.assertTrue(again[0]["reused"])
        self.assertEqual(again[0]["items"], remaining(plan, imported)[0]["items"])
        self.assertEqual(again[0]["items"][0]["quote"], "原文")
        self.assertEqual(again[0]["items"][0]["chapter"], "第一節")
        self.assertEqual(merge_selected(imported, selected), imported)
        self.notebook["sort"] += 1
        self.assertFalse(self.preview(imported)[0]["reused"])

    def test_edit_requires_explicit_selection(self):
        imported = list(selected_rows(self.preview(), ["1"], []))
        self.text = "改寫段落"
        self.assertFalse(self.preview(imported)[0]["items"])
        changed = self.preview(imported, True)
        self.assertEqual(len(changed[0]["items"]), 1)
        self.assertFalse(list(selected_rows(changed, ["1"], [])))
        choice = list(selected_rows(changed, [], ["1:highlight:2"]))
        result = merge_selected(imported, choice)
        self.assertEqual(result[0]["history"][0]["text"], "新段落")
        self.assertEqual(result[0]["text"], self.text)
        self.assertFalse(remaining(changed, result)[0]["items"])
        self.assertFalse(self.preview(result)[0]["items"])
        with self.assertRaises(ValueError):
            merge_selected(result, choice)

    def test_new_and_ambiguous(self):
        self.notebook["book"]["author"] = "丙"
        with self.assertRaises(ValueError):
            list(selected_rows(self.preview(), ["1"], []))
        self.notebook["book"]["title"] = "未收錄的書"
        group = self.preview()
        self.assertEqual(group[0]["status"], "未收錄")
        imported = list(selected_rows(group, ["1"], []))
        self.assertFalse(self.preview(imported)[0]["items"])

    def test_failure_does_not_become_empty_result(self):
        self.text = ""
        with self.assertRaises(ValueError):
            self.preview()
        self.assertFalse(self.cache)
        self.text = "再次成功"
        self.assertTrue(self.preview()[0]["items"])

    def test_pagination(self):
        def mock(api, **params):
            if "cursor" in params:
                self.assertEqual(params["cursor"], 4)
                return {"rows": [6], "hasMore": 0}
            return {"rows": [4], "hasMore": 1}
        self.assertEqual(list(pages(mock, "books", "rows", "cursor", lambda _, r: r[-1])), [4, 6])
        with self.assertRaises(ValueError):
            list(pages(lambda *a, **kw: {"rows": [4], "hasMore": 1}, "books", "rows",
                       "cursor", lambda _, r: r[-1]))


class SourceTest(unittest.TestCase):
    def setUp(self):
        self.s = {"title": "原章", "highlights": ["原文"], "references": [0], "concepts": []}
        self.b = {"id": "b", "sections": [self.s], "concepts": {}}
        self.ref = {"chapter": 0, "kind": "highlight", "index": 0}
        self.saved = {"b": {"0": {"identity": section_identity(self.s), "summary": "舊摘要",
                                   "related": {}, "refs": [self.ref]}}}

    def test_append_preserves_verified_summary(self):
        self.s["syncedHighlights"] = ["新增劃線"]
        attach_review([self.b])
        attach_syntheses([self.b], self.saved)
        self.assertTrue(self.s["needsReview"])
        self.assertEqual(self.s["chapterSynthesis"], "舊摘要")

    def test_source_change_prevents_stale_link(self):
        self.s["highlights"] = ["已改"]
        attach_review([self.b])
        attach_syntheses([self.b], self.saved)
        self.assertNotIn("chapterSynthesis", self.s)
        link = {**self.ref, "digest": hashlib.sha256("原文".encode()).hexdigest()}
        review = {"b": {"thesis": "說明", "points": [{"name": "甲", "text": "意義", "refs": [link]}]}}
        attach_book_reviews([self.b], review)
        self.assertNotIn("deepReview", self.b)
        self.s["highlights"].append("原文")
        attach_book_reviews([self.b], review)
        self.assertEqual(self.b["conceptSources"]["甲"][0]["index"], 1)
