"""Preview and selectively import personal WeRead notes into an ignored local site."""
import argparse
import hashlib
from collections import defaultdict
import json
import os
import shutil
import unicodedata

from build import build
from sync_preview import write_selection
from highlight_review import attach_review, attach_syntheses, attach_book_reviews, section_identity
from import_popular import request, title_key
from library import ROOT, load_books

LOCAL = ROOT / ".weread-local"
NOTEBOOK_CACHE = LOCAL / "notebook-cache.json"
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


def fetch_entries(get, notebook):
    remote = str(notebook["bookId"])

    def make_entry(row, kind, id_field, text_field, chapter):
        text = row.get(text_field)
        if not isinstance(text, str) or not text.strip():
            return None
        return {"id": f"{remote}:{kind}:{row[id_field]}", "type": kind, "text": text,
                "chapter": chapter, "quote": row.get("abstract") or ""}
    chapters = {}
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
            chapter = (row.get("chapterName") or chapters.get(str(row.get("chapterUid")))
                       or ("未配對章節" if row.get("chapterUid") else "整本書評"))
            rows.append(make_entry(row, "thought", "reviewId", "content", chapter))
    if any(row is None for row in rows):
        raise ValueError(f"筆記內容不完整，請重新預覽 {remote}。")
    return rows


def entry_version(entry):
    values = [entry.get(field, "") for field in ("text", "quote", "chapter")]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


def same_entry(a, b):
    return entry_version(a) == entry_version(b)


def preview_rows(get, books, imported, overrides=None, cache=None, refresh=False):
    """Reuse complete remote snapshots only. Recompute the local diff on every preview."""
    by_id = {book["id"]: book for book in books}
    overrides = overrides or {}
    known = {row["id"]: row for row in imported}
    mappings = {row["remote"]: row["local"] for row in imported}
    cache = {} if cache is None else cache
    notebooks = pages(get, "/user/notebooks", "books", "lastSort",
                      lambda _, rows: rows[-1]["sort"] if rows else None, count=100)
    seen = set()
    for notebook in notebooks:
        remote = str(notebook["bookId"])
        if remote in seen or not (notebook.get("noteCount") or notebook.get("reviewCount")):
            continue
        seen.add(remote)
        info = notebook["book"]
        if remote in overrides or remote in mappings:
            local = overrides.get(remote, mappings.get(remote))
            if local and local not in by_id:
                raise ValueError("Missing local book for " + remote)
            status = "已收錄" if local else ("本機新書" if remote in mappings else "未收錄")
        else:
            local, status = match_book(info, books)

        signature = [notebook.get(field) for field in ("sort", "noteCount", "reviewCount")]
        snapshot = cache.get(remote)
        reused = bool(not refresh and None not in signature and snapshot
                      and snapshot["signature"] == signature)
        if reused:
            rows = snapshot["rows"]
        else:
            rows = fetch_entries(get, notebook)
            cache[remote] = {"signature": signature, "rows": rows}

        existing = {"highlight": set(), "thought": set()}
        for section in by_id[local]["sections"] if local else []:
            label = section.get("sourceLabel", "原始劃線")
            if label == "原始劃線":
                existing["highlight"].update(key(text) for text in section["highlights"])
            elif label in {"原始備忘錄", "原始讀書心得"}:
                existing["thought"].update(key(text) for text in section["highlights"])
        for entry in imported:
            if entry["remote"] == remote or (local and entry["local"] == local):
                existing[entry["type"]].add(key(entry["text"]))
        added, ids = [], set()
        for row in rows:
            if row["id"] in ids:
                continue
            ids.add(row["id"])
            previous = known.get(row["id"])
            if previous:
                if not same_entry(previous, row):
                    added.append({**row, "change": "edited", "previous": entry_version(previous)})
                continue
            normalized = key(row["text"])
            if normalized in existing[row["type"]]:
                continue
            existing[row["type"]].add(normalized)
            added.append(row)
        yield {"remote": remote, "local": local, "status": status, "title": info["title"],
               "author": info.get("author") or "", "items": added, "reused": reused}


def remaining(plan, imported):
    # Even an old preview must never overwrite a newer import.
    known = {row["id"]: row for row in imported}
    return [{**group, "items": [row for row in group["items"] if row["id"] not in known
             or (row.get("change") == "edited" and row.get("previous") == entry_version(known[row["id"]])
                 and not same_entry(known[row["id"]], row))]}
            for group in plan]


def merge_selected(imported, selected):
    merged = {row["id"]: row for row in imported}
    for item in selected:
        row = dict(item)
        edited = row.pop("change", None) == "edited"
        version = row.pop("previous", None)
        previous = merged.get(row["id"])
        if edited and (not previous or entry_version(previous) != version):
            raise ValueError("The preview has expired. Preview this note again.")
        if previous:
            if not edited or same_entry(previous, row):
                continue
            if row["local"] != previous["local"]:
                raise ValueError("Cannot move an edited note between editions.")
            row["history"] = previous.get("history", []) + [
                {key: previous[key] for key in ("text", "quote", "chapter")}]
        merged[row["id"]] = row
    return list(merged.values())


def selection_sheet(plan):
    destination = LOCAL / "sync-preview.html"
    write_selection(destination, plan, PREVIEW.stat().st_mtime)
    print(f"本機選取頁 {destination}")


def display_preview(plan, show_items):
    for book in plan:
        edited = sum(row.get("change") == "edited" for row in book["items"])
        highlights = sum(row["type"] == "highlight" and not row.get("change") for row in book["items"])
        thoughts = len(book["items"]) - highlights - edited
        if book["status"] in {"已收錄", "本機新書"} and not book["items"]:
            continue
        print(f'{book["remote"]}  {book["title"]}｜{book["status"]}｜新增劃線 {highlights}、想法／點評 {thoughts}、修訂 {edited}')
        if show_items:
            for row in book["items"]:
                if row.get("change") == "edited":
                    print("  修訂需逐條選取")
                if row["quote"]:
                    print("  原句：", row["quote"])
                print(f'  {row["id"]}｜{row["chapter"]}｜{row["text"]}')
    print(f'共比對 {len(plan)} 本，其中 {sum(bool(b.get("reused")) for b in plan)} 本沿用本機快取。')


def selected_rows(plan, book_ids, item_ids):
    for group in plan:
        for row in group["items"]:
            if group["remote"] not in book_ids and row["id"] not in item_ids:
                continue
            if row.get("change") == "edited" and row["id"] not in item_ids:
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
    baseline = read_json(LOCAL / "review-baseline.json", {})
    for book in books:
        identities = baseline.get(book["id"], {})
        for i, section in enumerate(book["sections"]):
            if (section.get("chapterSynthesis") and str(i) in identities
                    and identities[str(i)] != section_identity(section)):
                section["needsReview"] = True
    attach_book_reviews(books, read_json(LOCAL / "deep-reviews.json", {}))
    shutil.copytree(ROOT / "covers", LOCAL / "covers", dirs_exist_ok=True)
    if not (LOCAL / "sync-preview.html").exists():
        if PREVIEW.exists():
            selection_sheet(remaining(read_json(PREVIEW, []), imported))
        else:
            (LOCAL / "sync-preview.html").write_text(
                '<meta charset="utf-8"><p>請先執行 python3 -B sync_weread.py preview，再回到此頁。</p>'
                '<a href="index.html#saved">返回我的複習</a>', encoding="utf-8")
    staging = LOCAL / "index.tmp"
    build(books, staging)
    staging.replace(LOCAL / "index.html")
    pending = [{"book": b["id"], "chapter": i, "title": s["title"]}
               for b in books for i, s in enumerate(b["sections"])
               if s.get("highlightReview") and (not s.get("chapterSynthesis") or s.get("needsReview"))]
    save_json(LOCAL / "pending-reviews.json", pending)
    return pending


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("build", help="Rebuild the private site without network access.")
    preview = commands.add_parser("preview", help="Read WeRead and write a local preview.")
    preview.add_argument("--refresh", action="store_true", help="Recheck every notebook, including same-count edits.")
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
        if args.command == "build":
            pending = build_local(books, imported)
            print(f"本機版已建置，待整理 {len(pending)} 節。")
            return
        if args.command == "preview":
            if args.cached and (args.refresh or args.match):
                parser.error("--cached cannot refresh or rematch books.")
            if args.cached:
                if not PREVIEW.exists():
                    parser.error("No saved preview.")
                plan = remaining(read_json(PREVIEW, []), imported)
                selection_sheet(plan)
                display_preview(plan, args.items)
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
            owner = hashlib.sha256(api_key.encode()).hexdigest()
            stored = read_json(NOTEBOOK_CACHE, {})
            cache = stored["books"] if stored.get("owner") == owner else {}
            plan = list(preview_rows(lambda api, **params: request(api_key, api, **params),
                                     books, imported, overrides, cache, args.refresh))
            save_json(NOTEBOOK_CACHE, {"owner": owner, "books": cache})
            save_json(PREVIEW, plan)
            selection_sheet(plan)
            display_preview(plan, args.items)
            return
        plan = remaining(read_json(PREVIEW, []), imported)
        available_books = {group["remote"] for group in plan if group["items"]}
        available_items = {row["id"] for group in plan for row in group["items"]}
        if set(args.book) - available_books or set(args.item) - available_items:
            parser.error("Unknown selection. Use the IDs shown in the latest preview.")
        rows = list(selected_rows(plan, args.book, args.item))
        if not rows:
            parser.error("No selected items in the local preview. Run preview first.")
        result = merge_selected(imported, rows)
        pending = build_local(books, result)
        save_json(IMPORTED, result)
        updated = remaining(plan, result)
        original_time = PREVIEW.stat().st_mtime
        save_json(PREVIEW, updated)
        os.utime(PREVIEW, (original_time, original_time))
        selection_sheet(updated)
        print(f"已匯入 {len(rows)} 則，待整理 {len(pending)} 節。")
        print(f"Local site: {LOCAL / 'index.html'}")
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"WeRead sync failed: {error}\n")


if __name__ == "__main__":
    main()
