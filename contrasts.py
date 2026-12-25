"""Resolve editorial comparisons against the same snapshot as the chapter reader."""
import hashlib
import json
import re
import warnings

from library import ROOT, load_topics


def resolve_line(book, kind, pointer):
    """Require the chapter and exact passage, even after a sync changes the order."""
    chapter, index, expected = pointer

    def rows(section):
        if kind == "popular":
            return [r["text"] for r in section.get("popularHighlights", [])]
        return section["highlights"] + section.get("syncedHighlights", [])

    def matches(section, text):
        raw = (section["title"] + "\n" + text).encode()
        return hashlib.sha256(raw).hexdigest()[:24] == expected

    sections = book["sections"]
    current = rows(sections[chapter]) if 0 <= chapter < len(sections) else []
    if not (0 <= index < len(current) and matches(sections[chapter], current[index])):
        found = [(i, j) for i, s in enumerate(sections)
                 for j, text in enumerate(rows(s)) if matches(s, text)]
        if len(found) != 1:
            raise ValueError(f'{book["id"]} {kind} {pointer} has {len(found)} matches')
        chapter, index = found[0]
    section = sections[chapter]
    heading = {k: section[k] for k in ("title", "chapterContext", "aliasOf") if k in section}
    return [dict(chapter=chapter, kind=kind, index=index), rows(section)[index], heading]


def perspective(catalog, side):
    book = catalog.get(side["book"], {})
    name = side["concept"]
    point = next((p for p in book.get("deepReview", {}).get("points", []) if p["name"] == name), None)
    if not point or name not in book["concepts"]:
        raise ValueError(f'Missing perspective for {side["book"]} / {name}')
    lines = [resolve_line(book, "highlight", side["personal"]),
             resolve_line(book, "popular", side["popular"])]
    if lines[0][1] == lines[1][1]:
        raise ValueError(f'Duplicate passages for {side["book"]} / {name}')
    return dict(book=book["id"], angle=side["angle"], text=point["text"], name=name,
                concept=list(book["concepts"]).index(name), lines=lines)


def review_topics(books, *, strict=False):
    topics = load_topics(books)
    specs = json.loads((ROOT / "contrasts.json").read_text(encoding="utf-8"))
    if specs.keys() - {topic["id"] for topic in topics}:
        raise ValueError("Unknown comparison topic")
    catalog = {b["id"]: b for b in books}
    for topic in topics:
        topic["cases"], topic["menu"] = [], []
        seen = set()
        for spec in specs.get(topic["id"], []):
            key = spec["id"]
            ids = [s["book"] for s in spec["sides"]]
            if (not re.fullmatch(r"[a-z0-9-]+", key) or key in seen or len(ids) != 3
                    or len(set(ids)) != 3 or len(spec["pairs"]) != 3 or not all(spec["pairs"])):
                raise ValueError(f'Invalid comparison {topic["id"]}/{key}')
            seen.add(key)
            try:
                sides = [perspective(catalog, side) for side in spec["sides"]]
            except ValueError as exc:
                if strict:
                    raise
                # A local sync may have unreviewed or missing chapters.
                warnings.warn(f'Skipping {topic["id"]}/{key}: {exc}')
                continue
            topic["cases"].append({**spec, "sides": sides})
            topic["menu"].append([key, spec["question"], ids])
    return topics
