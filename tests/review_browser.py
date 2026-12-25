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
        page.wait_for_function("!document.querySelector('#content [role=status]')")
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width, route)

    go("library", ".book-card")
    assert page.locator(".book-card").count() == len(site["books"]) and not parts
    page.wait_for_function("document.images[0].naturalWidth>0")
    assert not page.locator(".book-card img").last.get_attribute("src")
    page.locator(".book-card").last.scroll_into_view_if_needed()
    page.wait_for_function("Array.from(document.images).at(-1).naturalWidth>0")
    go("daily", ".daily")
    assert page.locator(".daily").count() == 6
    day = (date.today() - date(1970, 1, 1)).days
    if 0 <= day - site["firstDay"] < 15 * len(site["dailyAssets"]):
        assert len(parts) == 1
    page.locator(".daily .star").first.click()
    before = len(parts)
    go("topic/risk", ".compare")
    assert len(parts) == before + 1
    go("saved", "#content article")
    assert "位置已變動" not in page.locator("main").inner_text()
    go("book/note-60/home", ".book-hero")
    go("book/note-60/chapters", ".entry")
    go("book/note-60/chapters/popular", ".peak")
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
    page.locator("[data-sort=heat]").click()
    assert page.locator("#col-popular button.star[aria-pressed=true]").count() == 1
    votes = page.locator("#col-popular .line-meta span:last-of-type").all_text_contents()
    numbers = [int(v.split()[0].replace(",", "")) for v in votes]
    assert numbers == sorted(numbers, reverse=True)
    page.locator("[data-jump=col-popular]").click()
    go("book/note-60/chapter/18/popular/1", "blockquote:focus")
    go("book/note-12/chapter/100", ".chapter-summary")
    pos = page.locator("#chapter-list a[aria-current]").bounding_box()
    assert 0 <= pos["x"] < width and 0 <= pos["y"] < 844
    go("book/note-42/home", ".deep")
    go("graph/book/note-43", ".tree")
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
        ("book/note-60/minute", ".minute .quote-item a:not(.match)"),
        ("book/note-60/five", ".five .quote-item a:not(.match)"),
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
    page.locator(".study-nav a").first.click()
    page.locator(".takeaways strong a").first.click()
    page.locator(".trail").wait_for()
    page.locator(".trail .line-meta a").first.click()
    page.locator("blockquote:focus").wait_for()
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
    assert not errors, errors
    context.close()
    print(f"{width}px OK")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
        for width in (320, 390, 768, 1280):
            check(browser, width)
        browser.close()
