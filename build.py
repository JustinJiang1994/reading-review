"""Build a standalone offline page or a split release from an approved snapshot."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess

from review_edits import enrich
from contrasts import review_topics
from library import ROOT, load_books


def render(data, output):
    styles = (ROOT / "styles.css").read_text(encoding="utf-8")
    reader = (ROOT / "reader.css").read_bytes()
    if "rotationAsset" in data:
        path = "volumes/" + hashlib.sha256(reader).hexdigest()[:24] + ".css"
        (output.parent / path).write_bytes(reader)
        data["readerStyle"] = path
    else:
        styles += reader.decode("utf-8")
    assets = {
        "<!-- BOOK DATA -->": json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c"),
        "/* STYLES */": styles.rstrip(),
        "/* PASSAGES */": (ROOT / "passages.js").read_text(encoding="utf-8").rstrip(),
        "/* READING */": (ROOT / "reading.js").read_text(encoding="utf-8").rstrip(),
        "/* RECALL */": (ROOT / "recall.js").read_text(encoding="utf-8").rstrip(),
        "/* FOCUS */": (ROOT / "focus.js").read_text(encoding="utf-8").rstrip(),
        "/* REVIEW */": (ROOT / "review.js").read_text(encoding="utf-8").rstrip(),
        "/* CONTRASTS */": (ROOT / "contrasts.js").read_text(encoding="utf-8").rstrip(),
        "/* APP */": (ROOT / "app.js").read_text(encoding="utf-8").rstrip(),
    }
    template = (ROOT / "template.html").read_text(encoding="utf-8")
    markers = re.compile("|".join(re.escape(marker) for marker in assets))
    page = markers.sub(lambda match: assets[match[0]], template)
    if "rotationAsset" in data:
        # Keep the shelf self-contained. Minify only the web application code,
        # leaving offline builds dependency-free and the JSON snapshot untouched.
        prefix, script = page.rsplit("<script>", 1)
        source, suffix = script.split("</script>", 1)
        compiler = ROOT / "node_modules" / "terser" / "bin" / "terser"
        if not compiler.is_file():
            raise RuntimeError("Run npm ci --ignore-scripts before building the web edition.")
        # Only receivePart is used by the data files. Keep the entry points
        # the VM regression suite exercises against the actual release too.
        reserved = ("receivePart,chapterReview,render,showPreview,books,escape,materialCounts,"
                    "resolveItem,dailyItems,orderSections,secondary,ancillary,indexModel,sectionPicks,"
                    "minutePlan,fivePlan,compareLines,sourceHash,rowText,lineKey,crossBookTopicsById,"
                    "site,readingPool,expandRotation,profileView,excerptPairs,hotNeighbors,"
                    "sectionRows,reviewOrder,excerptRange,digestOverlap")
        compact = subprocess.check_output(
            ["node", compiler, "--compress", "passes=2", "--mangle", f"toplevel,reserved=[{reserved}]"],
            input=source.encode("utf-8")).decode("utf-8")
        page = prefix + "<script>" + compact + "</script>" + suffix
    output.write_text(page, encoding="utf-8")


def checked_sources(b, pointers, points=None):
    selected = {}
    for name, (i, kind, j, digest) in pointers.items():
        if kind not in ("highlight", "popular") or not 0 <= i < len(b["sections"]):
            continue
        section = b["sections"][i]
        lines = (section.get("popularHighlights", []) if kind == "popular"
                 else section["highlights"] + section.get("syncedHighlights", []))
        if not 0 <= j < len(lines):
            continue
        text = lines[j]["text"] if kind == "popular" else lines[j]
        inputs = [section["title"], text]
        # Additional pairs are editorial decisions outside the old point.refs.
        # A changed claim or a changed source invalidates the association.
        if points is not None:
            if name not in points:
                continue
            inputs = [points[name], kind, *inputs]
        if hashlib.sha256("\n".join(inputs).encode()).hexdigest()[:24] == digest:
            selected[name] = dict(chapter=i, kind=kind, index=j)
    return selected


def checked_variants(book, records):
    """Keep only reviewed groups whose chapter and every passage still match."""
    result = {}
    for chapter, groups in records.items():
        i = int(chapter)
        if not 0 <= i < len(book["sections"]):
            continue
        section = book["sections"][i]
        rows = section.get("popularHighlights", [])
        used = set()
        for indices, digest in groups:
            if len(indices) < 2 or len(set(indices)) != len(indices) or used.intersection(indices):
                raise ValueError(f"Invalid popular variants in {book['id']} chapter {i}")
            if not all(0 <= j < len(rows) for j in indices):
                continue
            parts = [section["title"], *(rows[j]["text"] for j in indices)]
            encoded = json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode()
            if hashlib.sha256(encoded).hexdigest()[:24] == digest:
                result.setdefault(i, []).append(indices)
                used.update(indices)
    return result


def outlines(books):
    records = json.loads((ROOT / "review-order.json").read_text(encoding="utf-8"))
    starts = json.loads((ROOT / "body-starts.json").read_text(encoding="utf-8"))
    preferred = json.loads((ROOT / "point-evidence.json").read_text(encoding="utf-8"))
    continued = json.loads((ROOT / "continued-evidence.json").read_text(encoding="utf-8"))
    additional = json.loads((ROOT / "additional-evidence.json").read_text(encoding="utf-8"))
    variants = json.loads((ROOT / "popular-variants.json").read_text(encoding="utf-8"))
    result = {"starts": {}, "evidence": {}, "continued": {}, "additional": {}, "variants": {}}
    for b in books:
        groups = checked_variants(b, variants.get(b["id"], {}))
        if groups:
            result["variants"][b["id"]] = groups
        for group, records_by_book in (("evidence", preferred), ("continued", continued)):
            selected = checked_sources(b, records_by_book.get(b["id"], {}))
            if selected:
                result[group][b["id"]] = selected
        if b["id"] in additional:
            points = {p["name"]: p["text"] for p in b.get("deepReview", {}).get("points", [])}
            result["additional"][b["id"]] = checked_sources(b, additional[b["id"]], points)
        if b["id"] in starts:
            matches = [i for i, s in enumerate(b["sections"]) if s["title"] == starts[b["id"]]]
            if len(matches) == 1:
                result["starts"][b["id"]] = matches[0]
        record = records.get(b["id"])
        if not record:
            continue
        titles = json.dumps([s["title"] for s in b["sections"]], ensure_ascii=False)
        if record["titles"] == hashlib.sha256(titles.encode()).hexdigest():
            result[b["id"]] = record["groups"]
    return result


def guides(books, root=None):
    # Generate compact topic pages from the exact point references of this snapshot.
    catalog = {b["id"]: b for b in books}
    result = []
    for spec in json.loads((ROOT / "guides.json").read_text(encoding="utf-8")):
        lenses = []
        for key, name, question in spec["lenses"]:
            book = catalog.get(key, {})
            points = book.get("deepReview", {}).get("points", [])
            point = next((p for p in points if p["name"] == name), None)
            if not point:
                break
            lines = []
            for kind in ("highlight", "popular"):
                candidates = []
                for ref in point["refs"]:
                    if ref["kind"] != kind:
                        continue
                    chapter = book["sections"][ref["chapter"]]
                    i = ref["index"]
                    text = (chapter["popularHighlights"][i]["text"] if kind == "popular"
                            else (chapter["highlights"] + chapter.get("syncedHighlights", []))[i])
                    candidates.append([ref, text, chapter["title"]])
                if candidates:
                    preferred = spec.get("preferred", {}).get(key, {}).get(kind, "")
                    selected = next((r for r in candidates if preferred and r[1].startswith(preferred)), None)
                    lines.append(selected or min(candidates, key=lambda row: abs(len(row[1])-50)))
            lenses.append(dict(book=key, name=name, ask=question, text=point["text"],
                               concept=list(book["concepts"]).index(name), lines=lines))
        if len(lenses) == 4:
            data = {**spec, "lenses": lenses}
            row = dict(id=spec["id"], title=spec["title"], books=[item["book"] for item in lenses])
            if root:
                row["asset"] = store_part(root, data)
            else:
                row["data"] = data
            result.append(row)
    return result


def minutes(books):
    records = json.loads((ROOT / "minute.json").read_text(encoding="utf-8"))
    result = {}
    for b in books:
        item = records.get(b["id"])
        if not item or not b.get("deepReview"):
            continue
        names = {p["name"] for p in b["deepReview"]["points"] if p["refs"]}
        selected = [name for name, text in item[1] if text and name in names and name in b["concepts"]]
        if not item[0] or len(set(selected)) != 3 or len(item[1]) != 3:
            raise ValueError(f"Check minute guide sources for {b['id']}")
        result[b["id"]] = item
    return result


def practice(books):
    ids = {b["id"] for b in books}
    result = {}
    for line in (ROOT / "practice.txt").read_text(encoding="utf-8").splitlines():
        key, *items = line.split("|")
        key = "note-" + key if key.isdigit() else key
        if len(items) != 6 or key in result or not all(items):
            raise ValueError(f"Invalid practice entry: {key}")
        if key in ids:
            result[key] = list(zip(items[::2], items[1::2]))
    return result


def build(books, output=ROOT / "index.html"):
    enrich(books)
    render({"books": books, "guides": guides(books), "minutes": minutes(books), "practice": practice(books), "outlines": outlines(books), "crossBookTopics": review_topics(books)}, output)


def part_name(raw):
    return 'volumes/' + hashlib.sha256(raw).hexdigest()[:24] + '.js'


def store_part(root, payload):
    # External scripts work on file:// too, where browsers often disallow fetch.
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    raw = ("receivePart(" + text + ");\n").encode()
    path = part_name(raw)
    (root / path).write_bytes(raw)
    return path


def snapshot_books(source):
    page = source.read_text(encoding="utf-8")
    data = json.loads(re.search(r'id="book">(.*?)</script>', page, re.S)[1])
    for book in data["books"]:
        if "asset" not in book:
            yield book
            continue
        path = book["asset"]
        if not re.fullmatch(r"volumes/[a-f0-9]{24}\.js", path):
            raise ValueError("Invalid volume path")
        raw = (source.parent / path).read_bytes()
        if part_name(raw) != path:
            raise ValueError(f"Invalid part: {path}")
        full = json.loads(raw.decode().removeprefix("receivePart(").removesuffix(");\n"))
        if full["id"] != book["id"]:
            raise ValueError(f"Book mismatch: {path}")
        yield full


def build_web(books, output):
    enrich(books)
    topics = review_topics(books, strict=True)
    extras = json.loads(subprocess.check_output(
        ["node", ROOT / "web_index.cjs"], input=json.dumps(books, ensure_ascii=False).encode()))
    root = output.parent
    (root / "volumes").mkdir(parents=True, exist_ok=True)
    catalog = []
    for book, counts in zip(books, extras["counts"], strict=True):
        sections = book["sections"]
        first = sections[0] if sections else {}
        cover = book["metadata"].get("coverFile", "")
        small = cover.replace("covers/", "covers/small-", 1)
        catalog.append({
            **({"small": 1} if small != cover and (root / small).is_file() else {}),
            "id": book["id"], "metadata": {key: book["metadata"][key] for key in
                ("authors", "displayAuthor", "displayTitle", "coverFile", "category") if key in book["metadata"]},
            "asset": store_part(root, book),
            "counts": counts,
            "preview": book.get("deepReview", {}).get("thesis") or first.get("chapterSynthesis") or "",
        })
    by_id = {b["id"]: b for b in books}
    for topic in topics:
        excerpts = []
        for ref in topic["sources"]:
            section = by_id[ref["book"]]["sections"][ref["chapter"]]
            row = [section["title"], section["highlights"][ref["highlight"]]]
            if section.get("chapterContext") or section.get("aliasOf") is not None:
                row.append({k: section[k] for k in ("title", "chapterContext", "aliasOf") if k in section})
            excerpts.append(row)
        # Keep only the shelf, daily prompt and graph data in the entry page.
        details = {k: topic.pop(k) for k in ("content", "comparison", "action", "followUp", "cases") if k in topic}
        topic["contrast"] = details.get("comparison", {}).get("contrast")
        topic["excerptAsset"] = store_part(root, {"details": details, "rows": excerpts})
    render({"books": catalog, "guides": guides(books, root), "minuteAsset": store_part(root, minutes(books)), "outlineAsset": store_part(root, outlines(books)), "crossBookTopics": topics,
            "firstDay": extras["firstDay"], "practiceAsset": store_part(root, practice(books)),
            "dailyAssets": [store_part(root, batch) for batch in extras["batches"]],
            "rotationAsset": store_part(root, extras["rotation"]),
            "profileAsset": store_part(root, extras["profile"])}, output)


def build_portable(books, output):
    """Embed only the local jacket files referenced by the approved library."""
    if output.resolve() == (ROOT / "index.html").resolve() or output.suffix.lower() != ".html":
        raise ValueError("Choose a separate HTML file for the offline copy.")
    portable = []
    for book in books:
        info = book["metadata"].copy()
        cover = info.get("coverFile")
        if cover:
            path = (ROOT / cover).resolve()
            mime = {".jpg": "image/jpeg", ".png": "image/png"}.get(path.suffix.lower())
            if not mime or path.parent != (ROOT / "covers").resolve():
                raise ValueError(f"Expected a local cover for {book['id']}")
            info["coverFile"] = f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()
        portable.append({**book, "metadata": info})
    build(portable, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path, nargs="?")
    parser.add_argument("--web", type=Path, metavar="SNAPSHOT",
                        help="Split an already reviewed HTML snapshot into the web release.")
    parser.add_argument("--portable", type=Path, metavar="OUTPUT",
                        help="Make a self-contained HTML file from the current web snapshot.")
    args = parser.parse_args()
    try:
        if args.portable:
            if args.web or args.export:
                parser.error("Use --portable on its own.")
            books = list(snapshot_books(ROOT / "index.html"))
            build_portable(books, args.portable)
        elif args.web:
            if args.export:
                parser.error("Do not mix --web and a raw export.")
            books = list(snapshot_books(args.web))
            build_web(books, ROOT / "index.html")
        else:
            books = load_books(args.export)
            build(books)
    except ValueError as error:
        parser.error(str(error))
    print(f"Built the library with {len(books)} books.")


if __name__ == "__main__":
    main()
