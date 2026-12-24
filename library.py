"""Load the local book collection from its source files."""
import json
import re
from pathlib import Path

from history import read_imports

ROOT = Path(__file__).resolve().parent


def load_books(export=None):
    notes = json.loads((ROOT / "history-notes.json").read_text())
    if export:
        raw = export.read_text(encoding="utf-8-sig")
    else:
        primary_note = next(note["body"] for note in notes
                            if note["body"].splitlines()[0] == "**投资最重要的事**")
        raw = primary_note.replace("**投资最重要的事**", "投资最重要的事", 1)
    catalog = json.loads((ROOT / "catalog.json").read_text())
    parts = re.split(r"^◆[ \t]*(.+)$", raw, flags=re.M)
    header = [line.strip() for line in parts[0].splitlines() if line.strip()]
    if len(header) < 3:
        raise ValueError("The reading export must include a title and author.")
    title, author = header[1].strip("《》"), header[2]
    book = {"displayTitle": title, "displayAuthor": author, "category": "未分類", "tags": []}
    book.update(catalog.get(title, {}))
    sections = []
    for title, body in zip(parts[1::2], parts[2::2]):
        highlights = [entry.strip() for entry in re.split(r"^>>[ \t]*", body, flags=re.M)[1:]]
        sections.append({"title": title.strip(), "highlights": highlights})

    editorial = json.loads((ROOT / "review.json").read_text())
    if len(sections) != len(editorial["chapters"]) or any(not chapter["highlights"] for chapter in sections):
        raise ValueError("The source sections do not match this book's review notes.")
    if [int(match) for match in re.findall(r"^◆\s+(\d+) ", raw, flags=re.M)] != list(range(1, 22)):
        raise ValueError("The numbered chapters are out of order.")
    for section, (summary, concepts, references) in zip(sections, editorial.pop("chapters")):
        if not references or any(not 0 <= ref < len(section["highlights"]) for ref in references):
            raise ValueError(f"Invalid highlight reference in {section['title']}.")
        section.update(summary=summary, concepts=concepts, references=references)
    book.update(chapterCount=len(sections) - 2, highlightCount=sum(len(s["highlights"]) for s in sections))
    imported, reflection = read_imports(notes)
    if reflection:
        sections.append(reflection)
    primary = {**editorial, "id": "marks", "sections": sections, "metadata": book}
    books = [primary, *imported]
    bibliography_path = ROOT / "bibliography.json"
    if bibliography_path.exists():
        bibliography = json.loads(bibliography_path.read_text())
        for item in books:
            item["metadata"].update(bibliography.get(item["id"], {}))
    # Coauthor credits in the current catalog are space-delimited CJK names.
    # A romanized credit such as Mark Minervini is a single author.
    author_aliases = {"霍华德·马克斯": "霍華德・馬克斯"}
    for item in books:
        info = item["metadata"]
        credit = info["displayAuthor"]
        names = credit.split() if re.search(r"[\u3400-\u9fff]", credit) else [credit]
        info["authors"] = list(dict.fromkeys(author_aliases.get(name, name) for name in names if name))
    popular_path = ROOT / "popular-highlights.json"
    if popular_path.exists():
        popular = json.loads(popular_path.read_text())
        for item in books:
            chapters = popular.get(item["id"], {}).get("chapters", {})
            for section in item["sections"]:
                if section["title"] in chapters:
                    section["popularHighlights"] = chapters[section["title"]]

    return books


def load_topics(books):
    """Resolve curated references against the current chapter and highlight order."""
    books_by_id = {book["id"]: book for book in books}
    topics = json.loads((ROOT / "topics.json").read_text(encoding="utf-8"))
    seen = set()
    for topic in topics:
        if topic["id"] in seen or not re.fullmatch(r"[a-z0-9-]+", topic["id"]):
            raise ValueError(f"Invalid or duplicate topic ID: {topic['id']}")
        seen.add(topic["id"])
        for source in topic["sources"]:
            book = books_by_id.get(source["book"])
            matches = [
                (chapter, highlight)
                for chapter, section in enumerate(book["sections"] if book else [])
                if section.get("sourceLabel", "原始劃線") == "原始劃線"
                for highlight, text in enumerate(section["highlights"])
                if text.startswith(source["prefix"])
            ]
            if len(matches) != 1:
                raise ValueError(f"Expected a unique highlight for {topic['title']}: {source['prefix']}")
            source["chapter"], source["highlight"] = matches[0]
            del source["prefix"]
    for topic in topics:
        if "comparison" in topic:
            sides = topic["comparison"]["sides"]
            source_ids = [source["book"] for source in topic["sources"]]
            if (len(sides) != 2 or sides[0]["book"] == sides[1]["book"]
                    or any(source_ids.count(side["book"]) != 1 for side in sides)):
                raise ValueError(f"Invalid comparison for {topic['id']}")
        for relation in topic["relations"]:
            if relation["topic"] not in seen or relation["topic"] == topic["id"]:
                raise ValueError(f"Invalid relation from {topic['id']} to {relation['topic']}")
    return topics
