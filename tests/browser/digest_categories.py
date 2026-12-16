"""Daily Digest category cards open their posts (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/digest_categories.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
SEED = """() => { window.__fakeDb.digest_posts = [
  { id: 'd1', title: 'Pearl: RAPD grading', category: 'Clinical Pearls', body: 'x', source: null, publish_date: '2026-12-01', published: true },
  { id: 'd2', title: 'Journal: CXL review', category: 'Journal Highlights', body: 'x', source: 'https://pubmed.ncbi.nlm.nih.gov/1/', publish_date: '2026-12-02', published: true },
  { id: 'd3', title: 'Announcement: AIOC', category: 'Announcements', body: 'x', source: null, publish_date: '2026-12-03', published: true } ]; }"""
results = []
def check(ok, name, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:300]))
def serve(page):
    def handle(route):
        url = route.request.url
        if 'supabase-js' in url: return route.fulfill(status=200, content_type='text/javascript', body=FAKE)
        if url.startswith('https://ocued.test/'):
            path = url.split('https://ocued.test/', 1)[1].split('?')[0].split('#')[0]
            if path in ('', 'index.html'): return route.fulfill(status=200, content_type='text/html', body=HTML)
            f = ROOT / path
            if f.is_file(): return route.fulfill(status=200, content_type=MIME.get(f.suffix, 'application/octet-stream'), body=f.read_bytes())
            return route.fulfill(status=404, body='')
        return route.abort()
    page.route('**/*', handle)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true')
        page.goto('https://ocued.test/#dailyblog'); page.wait_for_timeout(1500); page.evaluate(SEED)
        titles = lambda: page.locator('#digestList h3').all_inner_texts()
        page.locator('[data-digest-cat="Clinical Pearls"]').click(); page.wait_for_timeout(700)
        check(titles() == [] and page.locator('.pearl-tile').count() >= 12 and page.text_content('#digestHeading') == 'Clinical Pearls' and page.is_visible('#digestShowAll'),
              f'[{dev}] Clinical Pearls card opens the subspecialty tiles (see clinical_pearls.py)', titles())
        page.locator('[data-digest-cat="Ophthalmology Updates"]').click(); page.wait_for_timeout(700)
        check(sorted(titles()) == ['Announcement: AIOC', 'Journal: CXL review'], f'[{dev}] Ophthalmology Updates shows journal highlights and announcements', titles())
        page.locator('[data-digest-cat="Case Discussions"]').click(); page.wait_for_timeout(700)
        check(titles() == [] and page.is_visible('#digestEmpty') and 'No Case Discussions posts' in page.inner_text('#digestEmpty'),
              f'[{dev}] Case Discussions with no posts says so clearly', page.inner_text('#digestEmpty'))
        page.locator('#digestShowAll').click(); page.wait_for_timeout(700)
        check(len(titles()) == 3 and page.text_content('#digestHeading') == 'Latest posts' and not page.is_visible('#digestShowAll'),
              f'[{dev}] Show all brings every post back', [titles(), page.text_content('#digestHeading'), page.is_visible('#digestShowAll')])
        page.locator('[data-digest-cat="Case Discussions"]').focus(); page.keyboard.press('Enter'); page.wait_for_timeout(700)
        check(page.text_content('#digestHeading') == 'Case Discussions', f'[{dev}] cards also work from the keyboard')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT digest categories: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
