"""Run with Playwright and Chromium installed. Uses isolated, temporary contexts."""
from pathlib import Path
import os
import json
import re
from datetime import date
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = (ROOT / "index.html").as_uri()
site = json.loads(re.search('id="book">(.*?)</script>', (ROOT / "index.html").read_text(), re.S)[1])


def check(browser, width):
    context = browser.new_context(viewport={"width": width, "height": 844},
                                  is_mobile=width <= 390, has_touch=width <= 390)
    page = context.new_page()
    page.set_default_timeout(5000)
    errors, parts = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda r: parts.append(r.url) if "volumes/" in r.url else None)

    def go(route, selector):
        page.goto(BASE + "#" + route, wait_until="commit")
        if route.startswith("book/"):
            home = "#book/" + route.split("/")[1] + "/home"
            page.locator(f'#book-name[href="{home}"]').wait_for(state="attached")
        page.locator(selector).first.wait_for()
        page.wait_for_function("!document.querySelector('#content > [role=status]')")
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width, route)

    go("library", ".book-card")
    assert page.locator(".book-card").count() == len(site["books"]) and not parts
    page.wait_for_function("document.images[0].naturalWidth>0")
    assert not page.locator(".book-card img").last.get_attribute("src")
    page.locator(".book-card").last.scroll_into_view_if_needed()
    page.wait_for_function("Array.from(document.images).at(-1).naturalWidth>0")
    last = page.locator('.shortcuts a[href="#book/note-60/minute"]')
    last.evaluate("a=>a.scrollIntoView({block:'center'})")
    before_scroll = page.evaluate("scrollY")
    last.click()
    page.locator(".minute").wait_for()
    page.go_back()
    page.locator(".book-card.returned a:focus").wait_for()
    assert abs(page.evaluate("scrollY") - before_scroll) < 3
    page.go_forward()
    page.locator(".minute").wait_for()
    page.go_back()
    page.locator(".book-card.returned a:focus").wait_for()
    assert abs(page.evaluate("scrollY") - before_scroll) < 3
    if width<=690:
        page.locator("#category-select").select_option("#library/0")
        page.wait_for_url("**#library/0")
    else:
        page.locator('.shelf-filters a[href="#library/0"]').click()
    page.locator('.shelf-filters a[href="#library/0"][aria-current]').wait_for(state="attached")
    last = page.locator('.shortcuts a[href="#book/note-60/minute"]')
    last.evaluate("a=>a.scrollIntoView({block:'center'})")
    before_y = last.bounding_box()["y"]
    last.click()
    page.locator(".minute").wait_for()
    page.locator('header a[href="#library/0"]:visible').first.click()
    page.locator(".book-card.returned a:focus").wait_for()
    assert page.url.endswith("#library/0") and abs(last.bounding_box()["y"] - before_y) < 3
    before = len(parts)
    go("daily", ".daily")
    assert page.locator(".daily").count() == 6
    day = (date.today() - date(1970, 1, 1)).days
    if 0 <= day - site["firstDay"] < 15 * len(site["dailyAssets"]):
        assert len(parts) == before + 1
    page.locator(".daily .star").first.click()
    before = len(parts)
    go("topic/risk", ".compare")
    assert len(parts) == before + 1
    go("saved", "#content article")
    assert "位置已變動" not in page.locator("main").inner_text()
    go("book/note-60/home", ".book-hero")
    go("book/note-60/chapters", ".entry")
    go("book/note-60/chapters/popular", ".peak")
    page.locator("#entry-18:focus").wait_for()
    page.locator('#entry-18 a[href$="/hot"]').click()
    page.locator("#col-popular:focus").wait_for()
    assert "第一章" in page.locator(".reader-chapter").inner_text()
    assert page.locator(".within").evaluate("e=>e.scrollWidth<=e.clientWidth")
    for i in [19, 20]:
        page.locator('.within [data-hot="1"]').click()
        page.wait_for_url(f"**/chapter/{i}/hot")
        page.locator("#col-popular:focus").wait_for()
    page.go_back()
    page.locator('.within [data-hot="1"]:focus').wait_for()
    page.locator("[data-back]").click()
    page.locator("#entry-18.returned a:focus").wait_for()
    assert page.locator("#jump-index").input_value() == "18"
    page.locator(".pager [data-jump=content]").click()
    page.wait_for_function("document.querySelector('#jump-index').selectedIndex===0")
    page.locator(".peak a").nth(1).click()
    page.locator("blockquote:focus").wait_for()
    page.locator(".within [data-jump=content]").click()
    assert page.evaluate("scrollY") < 110
    go("book/note-60/chapter/3", "#highlight-14")
    assert page.locator("#col-popular blockquote").count() == 20
    page.locator("[data-inline^=linked]").first.click()
    page.locator("blockquote:focus").wait_for()
    assert "chapter/3" in page.url
    page.locator("#col-popular button.star").first.click()
    assert page.locator(".heat-order").count() == 1 and not page.locator("[data-sort]").count()
    assert page.locator("#col-popular button.star[aria-pressed=true]").count() == 1
    go("book/note-2/chapter/18", "[data-sort=heat]")
    page.locator("[data-sort=heat]").click()
    votes = page.locator("#col-popular .line-meta span:last-of-type").all_text_contents()
    numbers = [int(v.split()[0].replace(",", "")) for v in votes]
    assert numbers == sorted(numbers, reverse=True)
    page.locator("[data-jump=col-popular]").click()
    go("book/note-60/chapter/18/popular/1", "blockquote:focus")
    go("book/note-12/chapter/100", ".chapter-summary")
    pos = page.locator("#chapter-list a[aria-current]").bounding_box()
    assert 0 <= pos["x"] < width and 0 <= pos["y"] < 844
    go("book/note-42/home", ".deep")
    go("book/marks/chapters/all/16", "#entry-16:focus")
    sample = page.locator("#entry-16 .best")
    assert sample.locator(".line-meta a:first-child").all_inner_texts() == [
        "熱門 1 ↗", "熱門 2 ↗", "熱門 4 ↗"]
    longer = sample.locator(".variant")
    longer.evaluate("a=>a.scrollIntoView({block:'center'})")
    before_y = longer.bounding_box()["y"]
    longer.click()
    page.locator("#popular-2:focus").wait_for()
    assert page.locator("#col-popular blockquote").count() == 20
    star = page.locator('#col-popular .star[data-star$="/popular/2"]')
    star.click()
    page.locator("#popular-2 + .line-meta .variant").click()
    page.locator("#popular-0:focus").wait_for()
    page.locator("#popular-0 + .line-meta .variant").click()
    page.locator("#popular-2:focus").wait_for()
    assert star.get_attribute("aria-pressed") == "true"
    star.click()
    page.locator(".within [data-back]").click()
    page.locator("#entry-16 .returned .variant:focus").wait_for()
    assert abs(longer.bounding_box()["y"] - before_y) < 3
    go("book/note-29/chapter/11/hot", "#col-popular:focus")
    page.locator('.within a[href$="/chapters/all/11"]').click()
    page.locator("#entry-11:focus").wait_for()
    assert page.locator("#entry-11 .variant").count() == 2
    assert page.locator("#entry-11 .best .line-meta a:first-child").last.inner_text() == "熱門 5 ↗"
    page.locator(".index-filter a").click()
    page.locator("#entry-11:focus").wait_for()
    assert page.locator("#entry-11 .variant").count() == 2
    go("book/note-12/chapters/all/6", "#entry-6:focus")
    assert page.locator("#entry-6 .best blockquote").count() == 2
    page.locator("#entry-6 .echo a").click()
    page.locator("#highlight-0:focus").wait_for()
    go("book/note-16/chapters/all/21", "#entry-21:focus")
    assert page.locator("#entry-21 .best blockquote").count() == 3
    for bid, section, kind, count in (("note-2", 10, "highlight", 1), ("note-56", 13, "popular", 2)):
        route = f"book/{bid}/chapters/all/{section}"
        go(route, f"#entry-{section}:focus")
        joint = page.locator(f"#entry-{section} .joint")
        assert joint.locator("blockquote").count() == 1
        assert joint.locator(".slice").count() == count
        stars = joint.locator(".star")
        assert stars.count() == count + 1
        stars.first.click()
        for j in range(count):
            part = joint.locator(".slice").nth(j)
            url = part.get_attribute("href")
            assert f"/{kind}/" in url
            matching = joint.locator(f'.star[data-star="{url}"]')
            assert matching.get_attribute("aria-pressed") == "false"
            matching.click()
            part.evaluate("e=>e.scrollIntoView({block:'center'})")
            y = part.bounding_box()["y"]
            part.click()
            page.locator("blockquote:focus").wait_for()
            assert page.url.endswith(url)
            assert page.locator(f'.star[data-star="{url}"]').get_attribute("aria-pressed") == "true"
            page.locator(".within [data-back]").click()
            page.locator(".returned .slice:focus").wait_for()
            assert abs(part.bounding_box()["y"] - y) < 3 and page.url.endswith(route)
            assert joint.locator('.star[aria-pressed=true]').count() == 2
            matching.click()
        stars.first.click()
    go("book/note-50/chapters/all/picks", "#entry-9 .joint .slice")
    assert page.locator("#entry-9 .slice").get_attribute("href") == "#book/note-50/chapter/2/highlight/4"
    go("graph/book/note-43", ".tree")
    go("graph/topic/risk", '.tree [href="#graph/book/note-36"]')
    go("graph/book/note-26", '.tree [href="#graph/topic/relationships"]')
    go("author/凌波", ".thread")
    go("profile", "progress")
    go("saved", "article .star")
    assert page.locator("article .star").count() == 2
    assert "位置已變動" not in page.locator("main").inner_text()
    for _ in range(2):
        page.locator("article .star").first.click()
    assert not errors, errors
    go("book/note-60/chapters", ".body-jump")
    page.locator(".body-jump").click()
    page.locator("#entry-3:focus").wait_for()
    assert page.locator("#jump-index").input_value() == "3"
    for n, (route, selector) in enumerate([
        ("book/note-60/minute", ".minute .quote-item .line-meta a:first-child"),
        ("book/note-60/five", ".five .quote-item .line-meta a:first-child"),
        ("book/note-60/personal", "#content .quote-item a:not(.match)"),
        ("guide/uncertainty", ".guide .quote-item a:not(.match)"),
        ("contrast/risk/safety", ".cases .quote-item .line-meta a"),
        ("book/note-60/chapters", ".entry .quote-item a:not(.match)"),
    ]):
        go(route, selector)
        item = page.locator(selector).nth(4)
        item.evaluate("a=>a.scrollIntoView({block:'center'})")
        before_y = item.bounding_box()["y"]
        item.click()
        page.locator("blockquote:focus").wait_for()
        if n % 2:
            page.locator("[data-back]").click()
        else:
            page.go_back()
        page.locator(".returned a:focus").wait_for()
        assert abs(item.bounding_box()["y"] - before_y) < 3, (route, before_y, item.bounding_box())
        assert page.url.endswith("#" + route)
    go("book/note-60/minute", ".minute")
    assert page.locator(".minute blockquote").count() == 5
    page.locator(".takeaways .match").first.click()
    page.locator("blockquote:focus").wait_for()
    page.locator("[data-back]").click()
    page.locator(".returned .match:focus").wait_for()
    page.locator(".minute .primary").click()
    page.locator(".five").wait_for()
    assert page.url.endswith("/five/more")
    assert page.locator(".five blockquote").count() == 10
    page.reload()
    page.locator(".five .idea").first.wait_for()
    assert "已排除速覽原句" in page.locator(".five").inner_text()
    page.locator("[data-jump=brief-first]").click()
    page.locator("#brief-first:focus blockquote").wait_for()
    assert page.locator(".five .within").evaluate("e=>e.scrollWidth<=e.clientWidth")
    for point in (3, 0, 3):
        page.locator(".point-picker").select_option(f"brief-point-{point}")
        target = page.locator(f"#brief-point-{point}:focus")
        target.wait_for()
        assert page.locator(".point-picker").input_value() == ""
        nav = page.locator(".five .within").bounding_box()
        assert nav["y"] + nav["height"] <= target.bounding_box()["y"] < 300
    for suffix, column in (("hot", "popular"), ("mine", "highlight")):
        shortcut = page.locator(f'.five .opposite[href$="/{suffix}"]').first
        shortcut.evaluate("a=>a.scrollIntoView({block:'center'})")
        before_y = shortcut.bounding_box()["y"]
        dest = shortcut.get_attribute("href")
        shortcut.click()
        page.locator(f"#col-{column}:focus blockquote").first.wait_for()
        assert page.url.endswith(dest)
        page.locator(".within [data-back]").click()
        page.locator(".returned .opposite:focus").wait_for()
        assert abs(shortcut.bounding_box()["y"] - before_y) < 3
    page.locator(".study-nav a").first.click()
    page.locator(".takeaways strong a").first.click()
    page.locator(".trail").wait_for()
    page.locator(".trail .line-meta a").first.click()
    page.locator("blockquote:focus").wait_for()
    go("book/note-33/five/more", ".idea .origin")
    for name in ("revisit", "origin"):
        link = page.locator(".idea ." + name).first
        dest = link.get_attribute("href")
        link.click()
        page.locator("blockquote:focus").wait_for()
        assert page.url.endswith(dest)
        page.locator("[data-back]").click()
        page.locator(f".{name}.returned:focus").wait_for()
    go("book/note-60/personal", ".mine-map")
    page.locator("#content .diff-tabs a").last.click()
    page.locator(".comparison-line").first.wait_for()
    assert page.url.endswith("/compare/mine")
    page.go_back()
    page.locator(".mine-map a").first.click()
    page.locator("#col-highlight:focus").wait_for()
    go("guide/uncertainty", ".guide")
    assert page.locator(".guide blockquote").count() == 8
    page.locator(".guide .quote-item a:not(.match)").last.click()
    page.locator("blockquote:focus").wait_for()
    go("book/note-60/five", ".five")
    assert page.locator(".five blockquote").count() == 10
    page.locator("[data-jump=brief-lines]").click()
    page.locator("#brief-lines .star").first.click()
    page.locator("#brief-lines .line-meta a").first.click()
    page.locator("blockquote:focus").wait_for()
    go("book/note-22/chapters/popular", ".peak")
    page.locator("#chapter-list a").nth(30).click()
    page.locator('[data-step="1"]').click()
    page.wait_for_function("document.querySelector('#jump-index').selectedIndex===31")
    section = page.locator("#jump-index").input_value()
    page.locator(f"#entry-{section} .line-meta a").first.click()
    page.locator("blockquote:focus").wait_for()
    page.locator('.within a').last.click()
    page.locator('.peak').first.wait_for()
    assert page.locator("#jump-index").input_value() == section
    page.reload()
    page.locator(f"#entry-{section}:focus").wait_for()
    assert page.locator("#jump-index").input_value() == section
    page.locator(".modes a").first.click()
    page.locator(".entry .best").first.wait_for()
    assert page.locator("#jump-index").input_value() == section
    page.locator(".index-filter a").click()
    page.wait_for_function("document.querySelectorAll('.entry').length===10")
    page.locator(".modes a").nth(1).click()
    page.wait_for_function("!document.querySelector('.entry .best')")
    page.locator(".index-filter a").click()
    page.wait_for_function("document.querySelectorAll('.entry').length>10")
    page.locator("[data-appearance]:visible").first.click()
    for setting in ("night", "larger", "wide"):
        page.locator(f'button[value="{setting}"]').click()
    page.locator("dialog form button").click()
    page.reload()
    page.locator(".entry").first.wait_for()
    assert page.locator('html[data-theme="night"][data-size="larger"][data-leading="wide"]').count()
    go("book/note-60/compare", ".diff-tabs")
    page.locator(".overlap-link").click()
    page.locator(".comparison-line .perspectives").first.wait_for()
    pair = page.locator(".comparison-line").first
    assert pair.locator("blockquote").count() == 2
    assert page.evaluate("!CSS.highlights || CSS.highlights.get('excerpt').size>0")
    pair.locator(".star").first.click()
    assert pair.locator(".star[aria-pressed=true]").count() == 1
    pair.locator(".star").first.click()
    pair.locator(".line-meta a").last.click()
    page.locator("blockquote:focus").wait_for()
    page.locator("[data-back]").click()
    page.locator(".comparison-line .returned a:focus").wait_for()
    page.locator(".diff-tabs a").nth(2).click()
    page.locator('a[href$="/hot/2"]').first.click()
    page.locator('a[href$="/hot/1"]').first.wait_for()
    page.locator(".comparison-line .line-meta a").first.click()
    page.locator("blockquote:focus").wait_for()
    go("forecast", ".quote-item")
    assert page.locator(".quote-item blockquote").count() == 4
    page.locator(".quote-item .line-meta a").last.click()
    page.locator("blockquote:focus").wait_for()
    go("saved", "article .star")
    assert page.locator("article .star").count() == 1
    assert "位置已變動" not in page.locator("main").inner_text()
    go("topics", ".case-start")
    assert page.locator(".case-picker optgroup option").count() == 26
    page.locator(".case-start").click()
    page.locator(".cases").wait_for()
    assert page.locator(".cases blockquote").count() == 6
    if width <= 810:
        page.locator('.angles [data-jump="lines-note-36"]').click()
        page.locator('#lines-note-36:focus').wait_for()
        page.locator('#lines-note-36 [data-jump="side-note-36"]').click()
        page.locator('#side-note-36:focus').wait_for()
    book = page.locator(".case-book").last
    book.evaluate("e=>e.scrollIntoView({block:'center'})")
    before_y = book.bounding_box()["y"]
    book.click()
    page.locator(".minute").wait_for()
    page.go_back()
    page.locator(".case-book.returned:focus").wait_for()
    assert abs(book.bounding_box()["y"] - before_y) < 3
    page.locator('.pairs a[href$="/ac"]').click()
    page.wait_for_function("document.querySelectorAll('.cases blockquote').length===4")
    assert page.url.endswith("#contrast/risk/safety/ac")
    page.reload()
    page.locator(".cases .pairs [aria-current][href$='/ac']").wait_for()
    assert page.locator(".cases .case-book").count() == 2
    before = len(parts)
    page.locator(".case-picker").select_option("#contrast/risk/loss")
    page.locator('a[aria-current][href$="/risk/loss"]').first.wait_for()
    assert len(parts) == before
    page.locator(".case-picker").select_option("#contrast/decision-making/outcome")
    page.locator('a[aria-current][href$="/outcome"]').first.wait_for()
    assert len(parts) == before + 1
    page.locator('.pairs a[href$="/bc"]').click()
    page.locator('.pairs [aria-current][href$="/bc"]').wait_for()
    page.locator('[data-jump="evidence"]').click()
    page.locator("#evidence:focus").wait_for()
    quote = page.locator(".cases .quote-item").last
    text = quote.locator("blockquote").inner_text()
    quote.locator(".star").click()
    quote.locator(".line-meta a").click()
    page.locator("blockquote:focus").wait_for()
    assert page.locator("blockquote:focus").inner_text() == text
    page.locator('[data-back]').click()
    page.locator(".returned a:focus").wait_for()
    assert page.url.endswith("#contrast/decision-making/outcome/bc")
    assert quote.locator(".star").get_attribute("aria-pressed") == "true"
    go("saved", "article .star")
    assert page.locator("article .star").count() == 2
    assert "位置已變動" not in page.locator("main").inner_text()
    page.locator('[href="#interests"]').click()
    page.locator('.interest-grid a[href="#interests/risk"]').click()
    page.locator(".interests").wait_for()
    assert page.locator(".interests blockquote").count() == 11
    page.locator(".interests .case-picker").select_option("#interests/relationships")
    page.locator('.interests h4 a[href="#book/note-26/personal"]').first.wait_for()
    page.reload()
    line = page.locator(".interests .quote-item").last
    line.locator(".star").click()
    text = line.locator("blockquote").text_content()
    line.locator(".line-meta a").click()
    page.locator("blockquote:focus").wait_for()
    assert text == page.locator("blockquote:focus").text_content()
    page.locator("[data-back]").click()
    page.locator(".interests .returned a:focus").wait_for()
    assert line.locator(".star").get_attribute("aria-pressed") == "true"
    go("saved", "article .star")
    assert page.locator("article .star").count() == 3
    assert "位置已變動" not in page.locator("main").inner_text()
    assert not errors, errors
    context.close()
    print(f"{width}px OK")


def check_first_lines(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844},
                                  is_mobile=True, has_touch=True, offline=True)
    page = context.new_page()
    page.set_default_timeout(5000)
    for book in site["books"]:
        bid = book["id"]
        page.goto(f"{BASE}#book/{bid}/home", wait_until="commit")
        page.locator(f'#book-name[href="#book/{bid}/home"]').wait_for(state="attached")
        nav = page.locator(".book-hero+.study-nav")
        nav.wait_for()
        assert nav.evaluate("e=>e.getBoundingClientRect().bottom<=innerHeight"), bid
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), bid
        if page.locator(".pair-link").count():
            page.locator(".pair-link").click()
            page.locator('.modes [aria-current][href$="/paired"]').wait_for()
            assert page.evaluate("""()=>{
                const active = document.querySelector('#jump-index').value;
                const first = document.querySelector('#entry-'+active+' blockquote').getBoundingClientRect();
                return first.top >= document.querySelector('.index-tools').getBoundingClientRect().bottom-1 &&
                    first.top+28 <= document.querySelector('.pager').getBoundingClientRect().top &&
                    document.documentElement.scrollWidth<=innerWidth;
            }"""), bid
        page.goto(f"{BASE}#book/{bid}/five/more", wait_until="commit")
        page.locator(f'#book-name[href="#book/{bid}/home"]').wait_for(state="attached")
        quote = page.locator("#brief-first blockquote")
        quote.wait_for()
        bottom = quote.evaluate("""e=>{
            const range = document.createRange();
            range.selectNodeContents(e);
            return range.getClientRects()[0].bottom;
        }""")
        assert 0 < bottom <= 844, (bid, bottom)
        page.locator("[data-jump=brief-first]").click()
        page.locator("#brief-first:focus").wait_for()
        nav = page.locator(".five .within").bounding_box()
        assert nav["y"] + nav["height"] <= quote.bounding_box()["y"] < 844, bid
    context.close()
    print(f'{len(site["books"])} book overviews, paired first screens, first lines and source jumps OK')


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
        for width in (320, 390, 768, 1280):
            check(browser, width)
        check_first_lines(browser)
        browser.close()
