"""Regression for the review-and-return loop, local backups and isolated failures.

Run with Playwright as for review_browser.py, optionally passing a portable
HTML file as the first argument. Requests to the test origin stay local.
"""
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://review.test/index.html'
SITE = json.loads(re.search('id="book">(.*?)</script>', (ROOT / "index.html").read_text(), re.S)[1])
KEY = "reading-review.v1"


def isolated(browser, width):
    ctx = browser.new_context(viewport=dict(width=width, height=844),
                              has_touch=width <= 390, is_mobile=width <= 390)
    errors = []
    ctx.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
    ctx.set_default_timeout(6000)
    return ctx, errors


def local_origin(ctx, blocked, paths):
    def fulfill(route):
        page = urlsplit(route.request.url)
        path = page.path.lstrip('/')
        if page.netloc != 'review.test' or not re.fullmatch(r'index\.html|(?:covers|volumes)/[\w.-]+', path):
            route.abort()
            return
        paths.append(path)
        if path in blocked:
            route.abort()
            return
        route.fulfill(path=ROOT / path)

    ctx.route('**/*', fulfill)


def route(page, base, name, selector):
    page.goto(base+'#'+name, wait_until='commit')
    if name.startswith('book/'):
        bid = name.split('/')[1]
        page.locator(f'#book-name[href="#book/{bid}/home"]').wait_for(state='attached')
    page.locator(selector).first.wait_for()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name


def test_reading(browser, width, base):
    ctx, errors = isolated(browser, width)
    paths = []
    ctx.on("request", lambda r: paths.append(r.url))
    # WebKit's simulated offline switch blocks file: documents too.
    if browser.browser_type.name == 'webkit':
        ctx.route(re.compile('^https?://'), lambda r: r.abort())
    else:
        ctx.set_offline(True)
    page = ctx.new_page()
    route(page, base, 'library', '.book-card')
    assert page.locator('.book-card').count() == len(SITE['books'])
    assert not any('volumes/' in p for p in paths)
    if width == 320:
        page.locator('.appearance:visible').first.click()
        for setting in ('night', 'larger', 'wide'):
            page.locator(f'button[value="{setting}"]').click()
        page.locator('dialog form button').click()

    route(page, base, 'book/marks/home', '.book-hero+.study-nav')
    page.locator('.pair-link').click()
    page.locator('#entry-2:focus').wait_for()
    jump = page.locator('#jump-index')
    assert jump.input_value() == '2'
    mobile = width <= 690
    assert (page.locator('.pager').bounding_box()['y'] > 700) == mobile
    page.locator('[data-step="1"]').click()
    page.locator('#entry-3:focus').wait_for()
    if mobile:
        page.locator('[data-step="-1"]').click()
    else:
        page.keyboard.press('ArrowLeft')
    page.locator('#entry-2:focus').wait_for()
    page.locator('.index-filter a').click()
    page.locator('.modes [aria-current][href$="/paired/picks"]').wait_for()
    assert jump.input_value() == '2'
    page.locator('.modes a[aria-label="只看摘要"]').click()
    page.locator('.modes [aria-current][href$="/summary/picks"]').wait_for()
    page.locator('.modes a[aria-label="同章對讀"]').click()
    page.locator('.modes [aria-current][href$="/paired/picks"]').wait_for()
    jump.select_option('10')
    page.locator('#entry-10:focus').wait_for()
    page.reload()
    page.locator('#entry-10:focus').wait_for()
    for kind in ('highlight', 'popular'):
        link = page.locator(f'#entry-10 .line-meta a[href*="/{kind}/"]').first
        href = link.get_attribute('href')
        link.evaluate("a=>a.scrollIntoView({block:'center'})")
        y = link.bounding_box()['y']
        link.click()
        page.locator('blockquote:focus').wait_for()
        assert page.url.endswith(href)
        star = page.locator(f'.star[data-star="{href}"]').first
        star.click()
        opposite = 'popular' if kind=='highlight' else 'highlight'
        switch = page.locator(f'.pair-step[href*="/{opposite}/"]')
        target = switch.get_attribute('href')
        switch.click()
        page.locator(f'.pair-step[aria-current][href="{target}"]').wait_for()
        assert page.locator('blockquote:focus').get_attribute('id') == '-'.join(target.split('/')[-2:])
        back = page.locator('.within [data-back]')
        assert '對讀' in back.inner_text()
        assert (back.bounding_box()['y'] > 700) == mobile
        back.click()
        page.locator('#entry-10 a:focus').wait_for()
        assert abs(link.bounding_box()['y']-y) < 3
        assert page.locator(f'#entry-10 .star[data-star="{href}"]').get_attribute('aria-pressed') == 'true'

    route(page, base, 'book/note-60/chapters/paired/18', '#entry-3:focus')
    assert page.locator('#entry-3 .line-meta a[href*="/chapter/18/popular/"]').count() == 1
    page.locator('#entry-3 .line-meta a[href*="/chapter/18/popular/"]').click()
    page.locator('.pair-step[href*="/chapter/3/highlight/"]').click()
    page.locator('.pair-step[aria-current][href*="/chapter/3/highlight/"]').wait_for()
    page.locator('[data-back]').click()
    page.locator('#entry-3 a:focus').wait_for()
    route(page, base, 'book/note-25/chapters/paired', '.button[href$="/chapters"]')
    page.locator('.button[href$="/chapters"]').click()
    page.locator('.entry').first.wait_for()
    assert not page.locator('.modes [href$="paired"]').count()
    assert not errors, errors
    assert all(p.startswith(('file:', 'data:')) for p in paths)
    if base != (ROOT/'index.html').as_uri():
        assert not any('volumes/' in p or '/covers/' in p for p in paths)
    ctx.close()
    print(f'{width}px: pairs, mode switching, reload, separate stars, return and empty book OK')


def test_storage(browser):
    ctx, errors = isolated(browser, 390)
    blocked, paths = set(), []
    local_origin(ctx, blocked, paths)
    page, other = ctx.new_page(), ctx.new_page()
    route(page, BASE, 'library', '.book-card')
    assert not any(p.startswith('volumes/') for p in paths)
    blocked.add(SITE['readerStyle'])
    route(page, BASE, 'book/marks/home', '#retry-load')
    blocked.clear()
    page.locator('#retry-load').click()
    page.locator('.book-hero').wait_for()
    route(other, BASE, 'book/note-60/home', '.book-hero')
    for tab in (page, other):
        tab.locator('.reading-controls .star').click()
    page.locator('.book-stars').click()
    page.locator('#saved-filter').wait_for()
    assert page.locator('#saved-list article').count() == 1
    assert page.url.endswith('#saved/marks')
    page.locator('#saved-filter').select_option('')
    page.wait_for_function("document.querySelectorAll('#saved-list article').length===2")
    page.locator('#saved-list article .star').first.click()
    page.locator('#star-status button').click()
    assert page.locator('#saved-list article').count() == 2
    with page.expect_download() as download:
        page.locator('#export-stars').click()
    backup = json.loads(download.value.path().read_text())
    assert set(backup) == {'format', 'stars'} and len(backup['stars']) == 2
    assert all(set(r) == {'hash', 'key'} for r in backup['stars'])
    assert not errors, errors
    ctx.close()

    ctx, errors = isolated(browser, 390)
    local_origin(ctx, blocked, paths)
    page = ctx.new_page()
    route(page, BASE, 'saved', '#saved-list > p')

    def upload(obj):
        page.locator('#star-file').set_input_files(dict(name='backup.json', mimeType='application/json',
                                                        buffer=json.dumps(obj).encode()))

    upload({})
    page.get_by_text('無法讀取備份', exact=False).wait_for()
    assert not page.locator('#saved-list article').count()
    stale = dict(backup['stars'][0], key='changed')
    invalid = dict(hash='https://example.invalid', key='not-a-route')
    upload(dict(backup, stars=backup['stars']+[stale, invalid, backup['stars'][0]]))
    confirm = page.get_by_role('button', name='確認合併')
    confirm.wait_for()
    assert not page.locator('#saved-list article').count()
    confirm.click()
    assert '已新增 2 筆，重複 1 筆，未匯入 2 筆' in page.locator('#star-status').inner_text()
    upload(backup)
    confirm.click()
    assert '已新增 0 筆' in page.locator('#star-status').inner_text()
    first = next(b['asset'] for b in SITE['books'] if b['id']=='marks')
    blocked.add(first)
    page.reload()
    page.locator('[data-retry-stars]').wait_for()
    assert page.locator('#saved-list article h3 a').count() == 1
    blocked.clear()
    page.locator('[data-retry-stars]').click()
    page.wait_for_function("document.querySelectorAll('#saved-list article h3 a').length===2")
    page.locator('#saved-filter').select_option('note-60')
    page.wait_for_url(BASE+'#saved/note-60')
    paths.clear()
    page.reload()
    page.locator('#saved-list article h3 a').wait_for()
    assert first not in paths
    page.evaluate("key=>localStorage.setItem(key,'bad json')", KEY)
    page.reload()
    page.locator('#storage-notice').wait_for()
    route(page, BASE, 'book/marks/home', '.book-hero')
    page.locator('.reading-controls .star').click()
    assert page.evaluate("key=>localStorage.getItem(key)", KEY)=='bad json'
    route(page, BASE, 'saved', '#saved-list article')
    assert not errors, errors
    ctx.close()
    print('Cross-tab bookmarks, filtering, undo, export, import, deduplication and retries OK')


if __name__=='__main__':
    with sync_playwright() as pw:
        engine = os.getenv('REVIEW_ENGINE','chromium')
        browser = getattr(pw, engine).launch(executable_path=os.getenv('REVIEW_BROWSER_PATH'))
        for width in (320,390,768,1280):
            test_reading(browser, width, (ROOT/'index.html').as_uri())
        if len(sys.argv)>1:
            for width in (390,1280):
                test_reading(browser,width,Path(sys.argv[1]).resolve().as_uri())
        test_storage(browser)
        browser.close()
