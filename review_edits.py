"""Editorial additions to the reviewed collection. Never match by chapter number alone."""
import hashlib
import json
from pathlib import Path


def enrich(books):
    edits = json.loads(Path(__file__).with_name("review-edits.json").read_text(encoding="utf-8"))
    for book in books:
        key = book["id"]
        sections = book["sections"]
        if key == "marks":
            for section in sections:
                extra = edits["chapters"].get(section["title"])
                if not extra or not section.get("chapterSynthesis"):
                    continue
                refs = section.get("synthesisSources", [])
                if not any(r["kind"] == "highlight" for r in refs) or any(r["kind"] == "popular" for r in refs):
                    continue
                hits = [i for i, item in enumerate(section.get("popularHighlights", []))
                        if hashlib.sha256(item["text"].encode()).hexdigest() == extra["digest"]]
                if len(hits) == 1 and section["chapterSynthesis"] == extra["original"]:
                    section["chapterSynthesis"] += extra["addition"]
                    refs.append({"chapter": sections.index(section), "kind": "popular", "index": hits[0]})
        if key not in edits["books"] or book.get("deepReview"):
            continue
        entry = edits["books"][key]
        sources = book.get("conceptSources", {})
        if not all(sources.get(name) for name in entry["points"]):
            continue
        if key == "note-42":
            # The earlier Black Swan concept index had popular passages only.
            hits = [(i, j) for i, s in enumerate(sections) if s.get("highlightReview") for j, text in
                    enumerate(s["highlights"] + s.get("syncedHighlights", []))
                    if hashlib.sha256(text.encode()).hexdigest() == entry["personal"]]
            if len(hits) != 1:
                continue
            i, j = hits[0]
            idx = list(book["concepts"]).index("預備意外")
            if idx not in sections[i]["concepts"]:
                sections[i]["concepts"].append(idx)
            link = {"chapter": i, "kind": "highlight", "index": j}
            if link not in sources["預備意外"]:
                sources["預備意外"].insert(0, link)
        book["deepReview"] = {field: entry[field] for field in ("question", "thesis", "limit", "application")}
        book["deepReview"]["points"] = [{"name": name, "text": text, "refs": sources[name]}
                                        for name, text in entry["points"].items()]
