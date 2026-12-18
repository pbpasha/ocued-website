"""Admin: delete thesis requests (permanent when no thesis work; removed-from-list and restorable when work or payments exist). Simulated, desktop and mobile."""
import json, re, sys, zipfile, io
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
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

SEED = """() => { const db = window.__fakeDb;
  db.profiles.push({ id: 's1', full_name: 'Dr Asha Rao', email: 'asha@ocued.test', mobile: '9876543210', college: 'GMC' });
  db.thesis_requests = [
    { id: 'r-old', student_id: 's1', service_type: 'Synopsis Preparation', thesis_topic: 'Old unapproved topic', status: 'rejected', created_at: '2026-12-01T10:00:00Z' },
    { id: 'r-done', student_id: 's1', service_type: 'Full Thesis Support', thesis_topic: 'Completed thesis', status: 'completed', quotation: 20000, created_at: '2026-12-02T10:00:00Z' },
    { id: 'r-new', student_id: 's1', service_type: 'Statistical Analysis', thesis_topic: 'Fresh request', status: 'submitted', created_at: '2026-12-03T10:00:00Z' } ];
  db.thesis_messages = [{ id: 'm1', request_id: 'r-old', sender_role: 'student', body: 'hi', admin_read: false, created_at: '2026-12-01T11:00:00Z' }];
  db.thesis_request_details = [{ request_id: 'r-old', document_path: 's1/r-old/1-synopsis.pdf' }];
  db.payments = [{ id: 'p1', request_id: 'r-done', amount: 20000, status: 'received' }]; }"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#admin'); page.wait_for_timeout(2500)
        page.evaluate("document.querySelector('[data-admin-tab=\\'requests\\']').click()"); page.wait_for_timeout(800)
        dels = page.locator('#adminRequestsList [data-req-delete]')
        check(dels.count() == 3, f'[{dev}] every request card has a Delete button', dels.count())
        check(page.inner_text('#adminRequestCount') == '3', f'[{dev}] 3 requests counted before deleting')
        msgs = []
        page.on('dialog', lambda d: (msgs.append(d.message), d.accept()))
        page.locator('[data-req-delete="r-old"]').click(); page.wait_for_timeout(1500)
        check(msgs and 'Old unapproved topic' in msgs[-1] and 'deleted permanently' in msgs[-1], f'[{dev}] asks for confirmation, naming the request', msgs[-1:] )
        check(not page.evaluate("window.__fakeDb.thesis_requests.some(r => r.id === 'r-old')") and 's1/r-old/1-synopsis.pdf' in page.evaluate("window.__fakeRemoved || []"),
              f'[{dev}] request with no thesis work is deleted for good, with its uploaded document')
        check('Deleted permanently' in page.inner_text('#adminSaveStatus') and page.locator('[data-req-delete="r-old"]').count() == 0 and page.inner_text('#adminRequestCount') == '2', f'[{dev}] it disappears and the count updates', page.inner_text('#adminSaveStatus'))
        page.locator('[data-req-delete="r-done"]').click(); page.wait_for_timeout(1500)
        check(page.evaluate("window.__fakeDb.thesis_requests.some(r => r.id === 'r-done' && r.admin_archived_at)") and 'Removed from the list' in page.inner_text('#adminSaveStatus') and page.locator('[data-req-delete="r-done"]').count() == 0,
              f'[{dev}] completed thesis with a payment is kept but removed from the list', page.inner_text('#adminSaveStatus'))
        check(page.inner_text('#adminRequestCount') == '1', f'[{dev}] count shows only listed requests')
        page.select_option('#adminStatusFilter', 'removed'); page.wait_for_timeout(500)
        check(page.locator('#adminRequestsList [data-req-restore="r-done"]').count() == 1 and page.locator('#adminRequestsList .admin-request').count() == 1, f'[{dev}] "Removed from list" filter shows it with Restore')
        page.locator('[data-req-restore="r-done"]').click(); page.wait_for_timeout(1500)
        page.select_option('#adminStatusFilter', ''); page.wait_for_timeout(500)
        check(page.locator('[data-req-delete="r-done"]').count() == 1 and page.inner_text('#adminRequestCount') == '2', f'[{dev}] Restore brings it back')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
