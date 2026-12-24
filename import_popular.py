"""Fetch public WeRead highlights for one locally matched book."""
import argparse
import json
import os
import re
import unicodedata
from collections import defaultdict
from urllib.request import Request, urlopen

from build import build
from library import ROOT, load_books
CACHE = ROOT / "popular-highlights.json"
GATEWAY = "https://i.weread.qq.com/api/agent/gateway"


def request(key, api, **params):
    body = json.dumps({"api_name": api, "skill_version": "1.0.6", **params}).encode()
    req = Request(GATEWAY, data=body, headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json",
    })
    with urlopen(req, timeout=30) as response:
        data = json.load(response)
    if data.get("upgrade_info"):
        raise ValueError(data["upgrade_info"].get("message") or "請先更新微信讀書技能。")
    if data.get("errcode") or data.get("errCode"):
        raise ValueError(data.get("errmsg") or data.get("errMsg") or f"WeRead rejected {api}")
    return data


def title_key(title):
    title = unicodedata.normalize("NFKC", title).strip()
    title = re.sub(r"^(?:第[0-9一二三四五六七八九十百]+[章节節回]|\d+\s+)\s*", "", title)
    return "".join(char for char in title if char.isalnum()).casefold()


def collect(book, remote_id, get):
    directory = get("/book/chapterinfo", bookId=remote_id)["chapters"]
    by_title = defaultdict(list)
    for remote in directory:
        by_title[title_key(remote["title"])].append(remote["chapterUid"])
    local_counts = defaultdict(int)
    for section in book["sections"]:
        local_counts[title_key(section["title"])] += 1

    chapters = {}
    skipped = []
    for section in book["sections"]:
        title = section["title"]
        normalized = title_key(title)
        ids = by_title[normalized]
        if not normalized or len(ids) != 1 or local_counts[normalized] != 1 or int(ids[0]) <= 0:
            skipped.append(title)
            continue

        uid = int(ids[0])
        payload = get("/book/bestbookmarks", bookId=remote_id, chapterUid=uid)
        if "items" not in payload or not isinstance(payload["items"], list):
            raise ValueError(f"Unexpected highlight response for {title}")
        chapters[title] = [
            {"text": row["markText"], "count": row.get("totalCount")}
            for row in payload["items"]
            if str(row.get("chapterUid")) == str(uid)
            and isinstance(row.get("markText"), str) and row["markText"].strip()
        ]
    return chapters, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("book", help="Local book ID from the book's URL")
    parser.add_argument("weread_id", help="WeRead bookId for the matching edition")
    args = parser.parse_args()
    key = os.environ.get("WEREAD_API_KEY")
    if not key:
        parser.error("WEREAD_API_KEY is missing.")
    books = load_books()
    book = next((item for item in books if item["id"] == args.book), None)
    if book is None:
        parser.error(f"Unknown local book: {args.book}.")
    try:
        chapters, skipped = collect(book, args.weread_id, lambda api, **params: request(key, api, **params))
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"Import failed: {error}\n")
    if not chapters:
        parser.exit(1, "No unambiguous chapter matches. Verify the WeRead edition.\n")
    data = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    data[args.book] = {"bookId": args.weread_id, "chapters": chapters}
    temporary = CACHE.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(CACHE)
    print(f"Matched {len(chapters)} chapters, imported {sum(map(len, chapters.values()))} highlights.")
    if skipped:
        print("Unmatched chapters:", "、".join(skipped))
    build(load_books())


if __name__ == "__main__":
    main()
