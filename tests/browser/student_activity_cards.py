"""Home thesis-activity boxes open thesis tracking (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/student_activity_cards.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
SEED = """() => { const db = window.__fakeDb, me = '00000000-0000-4000-8000-0000000000a1';
  db.thesis_requests = [
    { id: 'r3', student_id: me, thesis_topic: 'Newest: KAP study', status: 'accepted', quotation: 35000, created_at: '2026-12-15T00:00:00Z' },
    { id: 'r2', student_id: me, thesis_topic: 'Quoted: RNFL study', status: 'quoted', quotation: 30000, created_at: '2026-12-10T00:00:00Z' },
    { id: 'r1', student_id: me, thesis_topic: 'Old finished study', status: 'completed', quotation: 20000, created_at: '2026-10-01T00:00:00Z' } ]; }"""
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
        def home():
            page.goto('about:blank'); page.goto('https://ocued.test/#home'); page.wait_for_timeout(1200)
            page.evaluate(SEED); page.evaluate("() => loadStudentOverview()"); page.wait_for_timeout(700)
        home()
        check(page.text_content('#studentRequestCount') == '3' and page.text_content('#studentActiveCount') == '2' and page.text_content('#studentQuoteCount') == '1',
              f'[{dev}] the three boxes show the counts', [page.text_content(x) for x in ('#studentRequestCount', '#studentActiveCount', '#studentQuoteCount')])
        for focus, expect in [('all', None), ('quoted', 'r2'), ('active', 'r3')]:
            home()
            page.locator(f'[data-request-focus="{focus}"]').click(); page.wait_for_timeout(1500)
            on = page.evaluate("() => location.hash") == '#updates' and page.locator('#myRequests .student-request').count() == 3
            if expect:
                box = page.locator(f'.student-request[data-request="{expect}"]').bounding_box()
                flashed = page.locator(f'.student-request[data-request="{expect}"].focus-flash').count() == 1
                check(on and flashed and box and 0 <= box['y'] < h * 0.6, f'[{dev}] "{focus}" box opens tracking and shows request {expect}', [on, flashed, box])
            else:
                check(on, f'[{dev}] "Requests submitted" opens thesis tracking')
        home(); page.evaluate("() => { window.__fakeDb.thesis_requests = window.__fakeDb.thesis_requests.filter(r => r.status !== 'quoted'); }")
        page.locator('[data-request-focus="quoted"]').click(); page.wait_for_timeout(1500)
        check('No quotation is waiting' in page.text_content('#myRequestsStatus'), f'[{dev}] with no quotation pending it says so', page.text_content('#myRequestsStatus'))
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT student activity cards: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
