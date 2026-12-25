"""List editorial work for the local sync only. Never include this file in a release."""
from html import escape
from urllib.parse import quote

from highlight_review import section_identity


def review_queue(books, saved, baseline):
    result = []
    for b in books:
        bid = b["id"]
        records = saved.get(bid, {})
        fixed = baseline.get(bid, {})
        ids = {str(i): section_identity(s) for i, s in enumerate(b["sections"]) if s.get("highlightReview")}
        for slot, digest in ids.items():
            i = int(slot)
            s = b["sections"][i]
            rec = records.get(slot, {})
            prior = fixed.get(slot) or rec.get("identity")
            reasons = []
            if not s.get("chapterSynthesis"):
                reasons.append("原摘要無法沿用" if prior else "新章節待整理")
            if prior and prior != digest:
                reasons.append("本節劃線或章名變動")
            changed = [int(k) for k, v in rec.get("related", {}).items() if ids.get(k) != v]
            if changed:
                reasons.append("關聯來源變動")
            if s.get("needsReview") and not reasons:
                reasons.append("新增劃線待核對")
            if not reasons:
                continue
            if s.get("chapterSynthesis"):
                s["needsReview"] = True
            result.append(dict(book=bid, chapter=i, title=s["title"], reasons=reasons,
                               related=changed, retained=bool(s.get("chapterSynthesis")),
                               own=s["highlightReview"]["own"], hot=s["highlightReview"]["popular"]))
    return result


def queue_page(books, entries):
    library = {b["id"]: b for b in books}
    body = ['<!doctype html><html lang="zh-Hant"><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width,initial-scale=1">',
            '<title>待更新的摘要</title><style>body{background:#faf9f5;color:#24322b;'
            'font:17px/1.8 system-ui;max-width:44rem;margin:2rem auto;padding:0 1rem}'
            'a{color:#285743}article{padding:1rem 0;border-top:1px solid #ccc}p{margin:.4rem 0}</style>',
            '<main><a href="index.html#saved">‹ 我的複習</a>',
            f'<h1>待更新的摘要 · {len(entries)} 節</h1>',
            '<p>依本機已匯入的資料與摘要來源比對。尚未選取的預覽內容不在此列。</p>']
    if not entries:
        body.append('<p>目前沒有待更新的章節。</p>')
    for row in entries:
        book = library[row["book"]]
        route = "index.html#book/" + quote(book["id"], safe="") + "/chapter/"
        state = "保留前次摘要" if row["retained"] else "僅列原文節錄"
        body.append(f'<article>{escape(book["metadata"]["displayTitle"])}<h2>'
                    f'<a href="{route}{row["chapter"]}">{escape(row["title"])}</a></h2>'
                    f'<p>{"、".join(row["reasons"])} · {state}</p>'
                    f'<p>個人 {row["own"]} · 熱門 {row["hot"]}</p>')
        for n in row["related"]:
            if 0 <= n < len(book["sections"]):
                body.append(f'<p>核對關聯位置 <a href="{route}{n}">{escape(book["sections"][n]["title"])}</a></p>')
            else:
                body.append('<p>原關聯位置不存在，請重新核對書目。</p>')
        body.append('</article>')
    return ''.join(body) + '</main></html>'
