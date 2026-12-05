"""Convert Apple Notes text from the History folder into book sections."""
import re

CATEGORIES = {
    "個人成長": (0, 4, 24, 25, 29, 37, 38, 45, 48, 50, 51, 61),
    "決策與思維": (1, 2, 10, 27, 39, 41, 54, 62),
    "經濟與社會": (3, 6, 8, 43, 47),
    "商業與傳記": (5, 9, 23, 52, 53, 55),
    "歷史": (12, 30),
    "文學與隨筆": (32, 40, 58),
    "親子": (49,),
    "交易與技術分析": (14, 15, 16, 17, 18, 19, 20, 21, 26, 31, 34),
}


def make_section(title, entries, label="原始劃線"):
    # Representative excerpts quote the source directly and keep the source order.
    candidate = next((i for i, text in enumerate(entries) if 22 <= len(text) <= 125), 0)
    excerpt = entries[candidate].splitlines()[0][:145]
    if len(excerpt) < len(entries[candidate]):
        excerpt += "…"
    return dict(title=title, highlights=entries, summary=excerpt, references=[candidate],
                concepts=[], summaryLabel="複習節錄", sourceLabel=label)


def read_imports(notes):
    books = {}
    review_note = None
    for i, note in enumerate(notes):
        body = note["body"]
        header = [line.strip().strip("*").strip() for line in re.split(r"^◆", body, maxsplit=1, flags=re.M)[0].splitlines()]
        header = [line for line in header if line]
        title = header[0].strip("《》")
        if title == "2023读书心得":
            review_note = body
            continue
        if title == "投资最重要的事":
            continue
        if title == "成功人士的七个习惯":
            chapters = re.split(r"^(习惯[一二三四五六七]：[^\n]+)$", body, flags=re.M)
            habits = [make_section(heading, [text.strip()], "原始備忘錄")
                      for heading, text in zip(chapters[1::2], chapters[2::2], strict=True)]
            continue
        author = ""
        count_line = next((j for j, line in enumerate(header) if re.fullmatch(r"\d+个笔记", line)), None)
        if count_line is not None and count_line >= 2:
            author = header[count_line - 1]
            if count_line >= 3 and header[1].startswith("《"):
                title = header[1].strip("《》")
        if title in books:
            previous = books[title]["sourceBodies"][0]
            if previous.split("\n", 1)[1] == body.split("\n", 1)[1]:
                continue
        category = next((name for name, members in CATEGORIES.items() if i in members), "投資理財")
        sections = []
        if re.search(r"^◆", body, re.M):
            parts = re.split(r"^◆[^\S\n]*(.+)$", body, flags=re.M)
            for heading, text in zip(parts[1::2], parts[2::2], strict=True):
                chunks = re.split(r"^>>[^\S\n]*", text, flags=re.M)
                if chunks[0].strip():
                    sections.append(make_section(heading.strip(), [chunks[0].strip()], "原始備忘錄"))
                entries = [chunk.strip() for chunk in chunks[1:] if chunk.strip()]
                if entries:
                    sections.append(make_section(heading.strip(), entries))
        else:
            parts = re.split(r"^\*\*\s*([^*\n]+?)\s*\*\*[^\S\n]*$", body, flags=re.M)
            for heading, text in zip(parts[1::2], parts[2::2], strict=True):
                if heading.strip("《》") == title:
                    continue
                entries = [chunk.strip() for chunk in re.split(r"^\* ", text, flags=re.M) if chunk.strip()]
                if entries:
                    label = "原始備忘錄" if heading == "点评" else "原始劃線"
                    sections.append(make_section(heading.strip(), entries, label))
        if not sections:
            raise ValueError(f"No readable material for {title}")
        book = books.setdefault(title, {
            "id": f"note-{i + 1}", "metadata": {
                "displayTitle": title, "displayAuthor": author, "category": category, "tags": [],
            }, "concepts": {}, "sections": [], "sourceBodies": [],
        })
        book["sections"].extend(sections)
        book["sourceBodies"].append(body)

    if review_note:
        parts = re.split(r"^\* (.+)$", review_note, flags=re.M)
        reflections = {}
        for title, text in zip(parts[1::2], parts[2::2], strict=True):
            entries = [entry.strip() for entry in re.split(r"^    \* ", text, flags=re.M) if entry.strip()]
            if not entries:
                continue

            reflections[title.strip()] = make_section("2023 讀書心得", entries, "原始讀書心得")
        for title, section in reflections.items():
            if title == "投资最重要的事":
                continue
            if title not in books:
                raise ValueError(f"Unmatched reading reflection: {title}")
            books[title]["sections"].append(section)
    else:
        reflections = {}

    habits_book = next(book for key, book in books.items() if key.startswith("高效能人士的七个习惯"))
    habits_book["sections"].extend(habits)
    for book in books.values():
        book.pop("sourceBodies")
        book["metadata"].update(
            sectionCount=len(book["sections"]),
            highlightCount=sum(len(s["highlights"]) for s in book["sections"] if "sourceLabel" not in s or s["sourceLabel"] == "原始劃線"),
        )
    return list(books.values()), reflections.get("投资最重要的事")
