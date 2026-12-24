"""Create local chapter review excerpts from the two highlight sources."""
import hashlib
import json
import re


def sentence(text):
    line = next((line.strip() for line in text.splitlines() if line.strip()), "")
    return re.split(r"(?<=[。！？])", line, maxsplit=1)[0] if len(line) > 160 else line


def attach_review(books):
    for book in books:
        chapters = []
        for index, section in enumerate(book["sections"]):
            label = section.get("sourceLabel", "原始劃線")
            if not section.get("popularOnly") and label not in {"原始劃線", "微信讀書劃線"}:
                continue
            own = section["highlights"] + section.get("syncedHighlights", [])
            public = section.get("popularHighlights")
            if not own and not public:
                continue
            own_index = section["references"][0] if section["references"] else 0
            points = []
            if own and sentence(own[own_index]):
                points.append({"source": "我的劃線", "text": sentence(own[own_index]),
                               "index": own_index, "kind": "highlight"})
            if public:
                popular = sorted(enumerate(public), key=lambda pair: -(pair[1].get("count") or 0))
                candidate = next(((i, row) for i, row in popular if sentence(row["text"]) and
                                  all(sentence(row["text"]) != point["text"] for point in points)), None)
                if candidate:
                    i, row = candidate
                    points.append({"source": "熱門劃線", "text": sentence(row["text"]),
                                   "index": i, "kind": "popular"})
            section["highlightReview"] = {"points": points, "own": len(own), "popular": len(public or []),
                                          "checked": public is not None}
            if points:
                chapters.append(index)
        book["highlightReviewChapters"] = chapters


def section_identity(section):
    own = section["highlights"] + section.get("syncedHighlights", [])
    popular = [entry["text"] for entry in section.get("popularHighlights", [])]
    material = json.dumps([section["title"], own, popular], ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(material.encode()).hexdigest()


def attach_syntheses(books, saved):
    """Keep editorial reviews first. Never reuse a position after its source text changed."""
    for book in books:
        sections = book["sections"]
        entries = saved.get(book["id"], {})
        identities = {str(i): section_identity(s) for i, s in enumerate(sections)
                      if s.get("highlightReview")}
        for i, section in enumerate(sections):
            if not section.get("highlightReview") or section.get("chapterSynthesis"):
                continue
            if book["id"] == "marks" and not section.get("sourceLabel") and section.get("summary"):
                section["chapterSynthesis"] = section["summary"]
                section["synthesisSources"] = [
                    {"chapter": i, "kind": "highlight", "index": ref} for ref in section["references"]
                ]
                continue
            entry = entries.get(str(i))
            if not entry or entry["identity"] != identities[str(i)]:
                continue
            if any(identities.get(key) != digest for key, digest in entry["related"].items()):
                continue
            for ref in entry["refs"]:
                source = sections[ref["chapter"]]["highlightReview"]
                count = source[{"highlight": "own", "popular": "popular"}[ref["kind"]]]
                if not 0 <= ref["index"] < count:
                    raise ValueError(f"Invalid chapter source for {book['id']} section {i}")
            section["chapterSynthesis"] = entry["summary"]
            section["synthesisSources"] = entry["refs"]
            if entry.get("parent"):
                section["chapterContext"] = entry["parent"]
            if "aliasOf" in entry:
                section["aliasOf"] = entry["aliasOf"]
