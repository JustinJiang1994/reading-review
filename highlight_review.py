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
        def still_valid(slot, expected):
            if identities.get(slot) == expected:
                return True
            # Retain the previous summary only when every old passage is still in place.
            if slot not in identities:
                return False
            source = sections[int(slot)]
            additions = source.get("syncedHighlights", [])
            return any(section_identity({**source, "syncedHighlights": additions[:n]}) == expected
                       for n in range(len(additions)))

        for i, section in enumerate(sections):
            if not section.get("highlightReview"):
                continue
            entry = entries.get(str(i))
            if section.get("chapterSynthesis") and (not entry or entry["summary"] != section["chapterSynthesis"]):
                continue
            if book["id"] == "marks" and not section.get("sourceLabel") and section.get("summary"):
                section["chapterSynthesis"] = section["summary"]
                section["synthesisSources"] = [
                    {"chapter": i, "kind": "highlight", "index": ref} for ref in section["references"]
                ]
                continue
            if not entry or not still_valid(str(i), entry["identity"]):
                continue
            if any(not still_valid(key, digest) for key, digest in entry["related"].items()):
                continue
            if entry["identity"] != identities[str(i)] or any(
                    identities[key] != digest for key, digest in entry["related"].items()):
                section["needsReview"] = True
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


def attach_book_reviews(books, saved):
    """Use only verified passages. Keep existing editorial summaries and concept IDs."""
    for book in books:
        review = saved.get(book["id"])
        if not review:
            continue
        sections = book["sections"]
        concepts = book["concepts"]
        positions = {}
        for j, section in enumerate(sections):
            for kind, texts in (
                ("highlight", section["highlights"] + section.get("syncedHighlights", [])),
                ("popular", [item["text"] for item in section.get("popularHighlights", [])]),
            ):
                for i, text in enumerate(texts):
                    digest = hashlib.sha256(text.encode()).hexdigest()
                    positions.setdefault((kind, digest), []).append((j, i))

        points = []
        for point in review["points"]:
            refs = []
            for ref in point["refs"]:
                choices = positions.get((ref["kind"], ref["digest"]), [])
                source = ref["chapter"], ref["index"]
                if source not in choices:
                    if len(choices) != 1:
                        continue
                    source = choices[0]
                refs.append({"chapter": source[0], "kind": ref["kind"], "index": source[1]})
            if not refs:
                continue
            text = point.get("text")
            if not text:
                slot = point["slot"]
                if not any(r["chapter"] == slot for r in refs):
                    continue
                text = sections[slot].get("chapterSynthesis")
            if not text:
                continue
            name = point["name"]
            concepts.setdefault(name, text)
            index = list(concepts).index(name)
            book.setdefault("conceptSources", {})[name] = refs
            for ref in refs:
                tags = sections[ref["chapter"]]["concepts"]
                if index not in tags:
                    tags.append(index)
            points.append({"name": name, "text": text, "refs": refs})
        if "thesis" in review and not book.get("highlightSynthesis") and len(points) == len(review["points"]):
            book["deepReview"] = {**review, "points": points}
            book["highlightSynthesis"] = [point["text"] for point in points]
