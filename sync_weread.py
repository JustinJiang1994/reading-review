"""Preview and selectively import personal WeRead notes into an ignored local site."""
import argparse
from collections import defaultdict
import json
import os
import shutil
import unicodedata

from build import build
from highlight_review import attach_review, attach_syntheses
from import_popular import request, title_key
from library import ROOT, load_books

LOCAL = ROOT / ".weread-local"
PREVIEW = LOCAL / "preview.json"
IMPORTED = LOCAL / "imported.json"
ALIASES = {"投資最重要的事": "投资最重要的事", "霍華德・馬克斯": "霍华德·马克斯"}


def key(text):
    text = ALIASES.get(text, text)
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def save_json(path, value):
    path.parent.mkdir(mode=0o700, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)


def pages(get, api, field, cursor_field, next_cursor, **params):
    seen = set()
    while True:
        batch = get(api, **params)
        rows = batch[field]
        yield from rows
        if not batch.get("hasMore"):
            return
        cursor = next_cursor(batch, rows)
        if cursor is None or cursor in seen:
            raise ValueError(f"{api} returned an invalid pagination cursor.")
        seen.add(cursor)
        params[cursor_field] = cursor


def match_book(info, books):
    isbn = key(info.get("isbn") or "")
    if isbn:
        matches = [b for b in books if b["metadata"].get("match") != "reference"
                   and key(b["metadata"].get("isbn") or "") == isbn]
        if len(matches) == 1:
            return matches[0]["id"], "已收錄"
    titles = [b for b in books if key(info["title"]) == key(b["metadata"]["displayTitle"])]
    authors = [b for b in titles if key(info.get("author") or "")
               and key(info["author"]) == key(b["metadata"]["displayAuthor"])]
    if len(authors) == 1:
        local_isbn = key(authors[0]["metadata"].get("isbn") or "")
        if not isbn or not local_isbn or isbn == local_isbn:
            return authors[0]["id"], "已收錄"
    return None, "待核對" if titles else "未收錄"


def preview_rows(get, books, imported, overrides=None):
    by_id = {book["id"]: book for book in books}
    overrides = overrides or {}
    known_ids = {entry["id"] for entry in imported}
    notebooks = pages(get, "/user/notebooks", "books", "lastSort",
                      lambda _, rows: rows[-1]["sort"] if rows else None, count=100)
    for notebook in notebooks:
        remote = str(notebook["bookId"])
        info = notebook["book"]
        if not (notebook.get("noteCount") or notebook.get("reviewCount")):
            continue
        if remote in overrides:
            local = overrides[remote]
            status = "已收錄" if local else "未收錄"
        else:
            local, status = match_book(info, books)
        sections = by_id[local]["sections"] if local else []
        highlight_keys = {
            key(text) for s in sections
            if s.get("sourceLabel", "原始劃線") == "原始劃線" for text in s["highlights"]
        }
        thought_keys = {
            key(text) for s in sections
            if s.get("sourceLabel") in {"原始備忘錄", "原始讀書心得"} for text in s["highlights"]
        }
        def make_entry(row, kind, id_field, text_field, chapter):
            text = row.get(text_field)
            if not isinstance(text, str) or not text.strip():
                return None
            return {"id": f"{remote}:{kind}:{row[id_field]}", "type": kind, "text": text,
                    "chapter": chapter, "quote": row.get("abstract") or ""}
        rows = []
        if notebook.get("noteCount"):
            response = get("/book/bookmarklist", bookId=remote)
            chapters = {str(c["chapterUid"]): c["title"] for c in response.get("chapters", [])}
            for row in response["updated"]:
                if row.get("type", 1) == 1:
                    rows.append(make_entry(row, "highlight", "bookmarkId", "markText",
                                           chapters.get(str(row.get("chapterUid")), "未配對章節")))
        if notebook.get("reviewCount"):
            reviews = pages(get, "/review/list/mine", "reviews", "synckey",
                            lambda response, _: response.get("synckey"), bookid=remote, count=20)
            for wrapped in reviews:
                row = wrapped["review"]
                chapter = row.get("chapterName") or ("未配對章節" if row.get("chapterUid") else "整本書評")
                rows.append(make_entry(row, "thought", "reviewId", "content", chapter))
        added = []
        for row in rows:
            if not row or row["id"] in known_ids:
                continue
            existing = highlight_keys if row["type"] == "highlight" else thought_keys
            if key(row["text"]) in existing:
                continue
            known_ids.add(row["id"])
            existing.add(key(row["text"]))
            added.append(row)
        yield {"remote": remote, "local": local, "status": status, "title": info["title"],
               "author": info.get("author") or "", "items": added}


def display_preview(plan, show_items):
    for book in plan:
        highlights = sum(row["type"] == "highlight" for row in book["items"])
        thoughts = len(book["items"]) - highlights
        if book["status"] == "已收錄" and not (highlights or thoughts):
            continue
        print(f'{book["remote"]}  {book["title"]}｜{book["status"]}｜新增劃線 {highlights}、想法／點評 {thoughts}')
        if show_items:
            for row in book["items"]:
                if row["quote"]:
                    print("  原句：", row["quote"])
                print(f'  {row["id"]}｜{row["chapter"]}｜{row["text"]}')
    print(f'共比對 {len(plan)} 本有劃線或想法的微信讀書書籍。')


def selected_rows(plan, book_ids, item_ids):
    for group in plan:
        for row in group["items"]:
            if group["remote"] not in book_ids and row["id"] not in item_ids:
                continue
            if group["status"] == "待核對":
                raise ValueError(f'{group["title"]} 的版本待核對，請先確認版本。')
            yield {**row, **{k: group[k] for k in ("remote", "local", "title", "author")}}


def attach_local_popular(books, cache):
    for book in books:
        chapters = cache.get(book["id"], {}).values()
        local_titles = defaultdict(list)
        remote_titles = defaultdict(int)
        for section in book["sections"]:
            if section.get("sourceLabel", "原始劃線") == "原始劃線":
                local_titles[title_key(section["title"])].append(section)
        for chapter in chapters:
            remote_titles[title_key(chapter["title"])] += 1
        for chapter in chapters:
            title, items = chapter["title"], chapter["items"]
            normalized = title_key(title)
            matches = local_titles[normalized]
            if normalized and len(matches) == 1 and remote_titles[normalized] == 1:
                matches[0]["popularHighlights"] = items
            elif items:
                book["sections"].append({
                    "title": title, "wereadTitle": title, "summary": "微信讀書讀者的熱門劃線",
                    "sourceLabel": "微信讀書熱門劃線", "popularOnly": True,
                    "popularHighlights": items, "highlights": [], "references": [], "concepts": [],
                })


def build_local(books, imported):
    by_id = {book["id"]: book for book in books}
    attach_local_popular(books, read_json(LOCAL / "popular.json", {}))
    groups = defaultdict(list)
    for row in imported:
        groups[row["local"] or f'weread-{row["remote"]}'].append(row)
    for book_id, rows in groups.items():
        first = rows[0]
        if book_id not in by_id:
            names = [first["author"]] if first["author"] else []
            by_id[book_id] = {"id": book_id, "concepts": {}, "sections": [], "metadata": {
                "displayTitle": first["title"], "displayAuthor": first["author"], "authors": names,
                "category": "未分類", "sectionCount": 0, "highlightCount": 0,
            }}
            books.append(by_id[book_id])
        book = by_id[book_id]
        sections = defaultdict(list)
        for row in rows:
            label = "微信讀書劃線" if row["type"] == "highlight" else "微信讀書想法／點評"
            text = f'原句：{row["quote"]}\n\n想法：{row["text"]}' if row["quote"] else row["text"]
            sections[row["chapter"], label].append(text)
        for (chapter, label), entries in sections.items():
            matches = [section for section in book["sections"]
                       if (section.get("popularOnly") or section.get("sourceLabel", "原始劃線") == "原始劃線")
                       and title_key(section.get("wereadTitle", section["title"])) == title_key(chapter)]
            if label == "微信讀書劃線" and chapter != "未配對章節" and len(matches) == 1:
                matches[0].setdefault("syncedHighlights", []).extend(entries)
                continue
            book["sections"].append({
                "title": f"{chapter} · {label}", "summary": entries[0], "summaryLabel": "筆記節錄",
                "sourceLabel": label, "highlights": entries, "references": [0], "concepts": [],
            })
        book["metadata"]["sectionCount"] = len(book["sections"])
        book["metadata"]["highlightCount"] += sum(row["type"] == "highlight" for row in rows)
    attach_review(books)
    summaries = read_json(LOCAL / "book-reviews.json", {})
    chapter_reviews = read_json(LOCAL / "chapter-reviews.json", {})
    book_samples = read_json(LOCAL / "popular-book-samples.json", {})
    popular_editions = read_json(LOCAL / "popular-editions.json", {})
    for book in books:
        if book["id"] in popular_editions:
            book["metadata"]["popularEdition"] = popular_editions[book["id"]]
        if book["id"] in book_samples:
            book["popularBookSamples"] = book_samples[book["id"]]
        if book["id"] in summaries:
            book["highlightSynthesis"] = summaries[book["id"]]
        for section in book["sections"]:
            summary = chapter_reviews.get(book["id"], {}).get(section["title"])
            if summary and section.get("highlightReview"):
                section["chapterSynthesis"] = summary
    attach_syntheses(books, read_json(LOCAL / "chapter-syntheses.json", {}))
    shutil.copytree(ROOT / "covers", LOCAL / "covers", dirs_exist_ok=True)
    build(books, LOCAL / "index.html")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    preview = commands.add_parser("preview", help="Read WeRead and write a local preview.")
    preview.add_argument("--items", action="store_true", help="Print the actual note text and item IDs.")
    preview.add_argument("--cached", action="store_true", help="Read the last local preview without calling WeRead.")
    preview.add_argument("--match", action="append", default=[], metavar="WEREAD_ID=LOCAL_ID",
                         help="Confirm a version manually; leave LOCAL_ID empty to treat as a new book.")
    apply = commands.add_parser("import", help="Import only selected entries from the last preview.")
    apply.add_argument("--book", action="append", default=[])
    apply.add_argument("--item", action="append", default=[])
    args = parser.parse_args()
    books = load_books()
    imported = read_json(IMPORTED, [])
    try:
        if args.command == "preview":
            if args.cached:
                if not PREVIEW.exists():
                    parser.error("No saved preview.")
                display_preview(read_json(PREVIEW, []), args.items)
                return
            overrides = {}
            local_ids = {book["id"] for book in books}
            for pair in args.match:
                remote, separator, local = pair.partition("=")
                if not separator or not remote or (local and local not in local_ids):
                    parser.error(f"Invalid match: {pair}")
                overrides[remote] = local or None
            api_key = os.environ.get("WEREAD_API_KEY")
            if not api_key:
                parser.error("WEREAD_API_KEY is missing.")
            plan = list(preview_rows(lambda api, **params: request(api_key, api, **params), books, imported, overrides))
            save_json(PREVIEW, plan)
            display_preview(plan, args.items)
            return
        plan = read_json(PREVIEW, [])
        available_books = {group["remote"] for group in plan if group["items"]}
        available_items = {row["id"] for group in plan for row in group["items"]}
        if set(args.book) - available_books or set(args.item) - available_items:
            parser.error("Unknown selection. Use the IDs shown in the latest preview.")
        rows = list(selected_rows(plan, args.book, args.item))
        if not rows:
            parser.error("No selected items in the local preview. Run preview first.")
        merged = {row["id"]: row for row in imported}
        merged.update((row["id"], row) for row in rows)
        result = list(merged.values())
        build_local(books, result)
        save_json(IMPORTED, result)
        print(f"Local site: {LOCAL / 'index.html'}")
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"WeRead sync failed: {error}\n")


if __name__ == "__main__":
    main()
