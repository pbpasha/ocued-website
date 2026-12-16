"""Dashboard count cards open the matching list (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/dashboard_counts.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
SEED = """() => { const db = window.__fakeDb, P = db.manual_thesis_projects[0];
  db.manual_thesis_projects.push({ ...P, id: '00000000-0000-4000-8000-000000000999', title: 'Planned thesis', status: 'planning' });
  db.manual_thesis_projects.push({ ...P, id: '00000000-0000-4000-8000-000000000998', title: 'Finished thesis', status: 'completed' }); }"""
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
def vis(page, sel): return page.locator(sel + ' >> visible=true').first

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        # Command Centre
        for label, flt in [('Total Requests', ''), ('In Progress', 'in_progress'), ('Completed', 'completed')]:
            page.goto('about:blank'); page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800)
            vis(page, f'#admin .stat:has(h3:text-is("{label}"))').click(); page.wait_for_timeout(500)
            check(page.is_visible('#adminStatusFilter') and page.input_value('#adminStatusFilter') == flt, f'[{dev}] "{label}" opens Requests filtered to "{flt or "all"}"', page.input_value('#adminStatusFilter'))
        page.goto('about:blank'); page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800)
        vis(page, '#admin .stat-mini [data-request-filter="open"]').click(); page.wait_for_timeout(500)
        check(page.input_value('#adminStatusFilter') == 'open' and page.is_visible('#adminStatusFilter'), f'[{dev}] "Pending review" opens requests waiting for review')
        page.goto('about:blank'); page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800)
        vis(page, '#admin .stat-mini [data-admin-tab="students"]').click(); page.wait_for_timeout(500)
        check(page.is_visible('#adminStudentSearch'), f'[{dev}] "Students" opens the student list')
        page.goto('about:blank'); page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800)
        vis(page, '#admin .stat:has(h3:text-is("Payments"))').click(); page.wait_for_timeout(800)
        check(page.evaluate("() => location.hash") == '#admin-payments', f'[{dev}] "Payments" opens Payments')
        page.goto('about:blank'); page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800)
        vis(page, '#admin .stat-mini [data-page="admin-thesis"]').click(); page.wait_for_timeout(800)
        check(page.evaluate("() => location.hash") == '#admin-thesis' and page.locator('#atInbox').count() == 1, f'[{dev}] "Unread messages" opens the message inbox page')
        # Manual Thesis
        page.goto('about:blank'); page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(1800); page.evaluate(SEED)
        page.evaluate("() => loadManualThesis()"); page.wait_for_timeout(800)
        for label, st, n in [('In progress', 'in_progress', 1), ('Planning', 'planning', 1), ('Completed', 'completed', 1), ('Total projects', '', 3)]:
            vis(page, '#admin-manual-thesis [data-manual-thesis-tab="dashboard"]').click(); page.wait_for_timeout(300)
            vis(page, f'#manualThesisDashboard .stat:has(h3:text-is("{label}"))').click(); page.wait_for_timeout(600)
            rows = page.locator('#manualThesisProjectList .item').count()
            check(page.is_visible('#manualThesisProjectList') and rows == n, f'[{dev}] Manual Thesis "{label}" lists {n} project(s)', rows)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="dashboard"]').click(); vis(page, '#manualThesisDashboard .stat:has(h3:text-is("Planning"))').click(); page.wait_for_timeout(400)
        check('Planning' in page.inner_text('#manualThesisFilterNote'), f'[{dev}] filtered list says what it shows')
        page.click('#manualThesisFilterNote [data-manual-show-all]'); page.wait_for_timeout(300)
        check(page.locator('#manualThesisProjectList .item').count() == 3, f'[{dev}] "Show all" lists every project again')
        page.focus('#manualThesisDashboard .stat:has(h3:text-is("Completed"))') if False else None
        check(not errs, f'[{dev}] no script errors', errs)
        ctx.close()
    browser.close()
print('RESULT dashboard_counts: %d passed, %d failed' % (sum(results), len(results) - sum(results)))
sys.exit(0 if all(results) else 1)
