"""Build the standalone offline reading site."""
import argparse
import json
import re

from library import ROOT, load_books, load_topics


def build(books, output=ROOT / "index.html"):
    assets = {
        "<!-- BOOK DATA -->": json.dumps({"books": books, "crossBookTopics": load_topics(books)}, ensure_ascii=False).replace("<", "\\u003c"),
        "/* STYLES */": (ROOT / "styles.css").read_text(encoding="utf-8").rstrip(),
        "/* READING */": (ROOT / "reading.js").read_text(encoding="utf-8").rstrip(),
        "/* APP */": (ROOT / "app.js").read_text(encoding="utf-8").rstrip(),
    }
    template = (ROOT / "template.html").read_text(encoding="utf-8")
    markers = re.compile("|".join(re.escape(marker) for marker in assets))
    page = markers.sub(lambda match: assets[match[0]], template)
    output.write_text(page, encoding="utf-8")


def main():
    from pathlib import Path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path, nargs="?")
    args = parser.parse_args()
    try:
        books = load_books(args.export)
    except ValueError as error:
        parser.error(str(error))
    build(books)
    print(f"Built the library with {len(books)} books.")


if __name__ == "__main__":
    main()
