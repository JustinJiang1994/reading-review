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
    go("book/note-60/five", ".five")
    assert page.locator("#brief-lines blockquote").count() == 10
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
    assert not errors, errors
    context.close()
    print(f"{width}px OK")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
        for width in (320, 390, 768, 1280):
            check(browser, width)
        browser.close()
