"""Build a standalone offline page or a split release from an approved snapshot."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

from library import ROOT, load_books, load_topics


def render(data, output):
    assets = {
        "<!-- BOOK DATA -->": json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c"),
        "/* STYLES */": (ROOT / "styles.css").read_text(encoding="utf-8").rstrip(),
        "/* PASSAGES */": (ROOT / "passages.js").read_text(encoding="utf-8").rstrip(),
        "/* READING */": (ROOT / "reading.js").read_text(encoding="utf-8").rstrip(),
        "/* APP */": (ROOT / "app.js").read_text(encoding="utf-8").rstrip(),
    }
    template = (ROOT / "template.html").read_text(encoding="utf-8")
    markers = re.compile("|".join(re.escape(marker) for marker in assets))
    page = markers.sub(lambda match: assets[match[0]], template)
    output.write_text(page, encoding="utf-8")


def build(books, output=ROOT / "index.html"):
    render({"books": books, "crossBookTopics": load_topics(books)}, output)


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
    topics = load_topics(books)
    extras = json.loads(subprocess.check_output(
        ["node", ROOT / "web_index.cjs"], input=json.dumps(books, ensure_ascii=False).encode()))
    root = output.parent
    (root / "volumes").mkdir(parents=True, exist_ok=True)
    catalog = []
    for book in books:
        sections = book["sections"]
        first = sections[0] if sections else {}
        catalog.append({
            "id": book["id"], "metadata": book["metadata"], "asset": store_part(root, book),
            "slotCount": sum(s.get("aliasOf") is None for s in sections),
            "preview": first.get("chapterSynthesis") or first.get("summary", ""),
        })
    render({"books": catalog, "crossBookTopics": topics,
            "rotationAsset": store_part(root, extras["rotation"]),
            "profileAsset": store_part(root, extras["profile"])}, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path, nargs="?")
    parser.add_argument("--web", type=Path, metavar="SNAPSHOT",
                        help="Split an already reviewed HTML snapshot into the web release.")
    args = parser.parse_args()
    try:
        if args.web:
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
