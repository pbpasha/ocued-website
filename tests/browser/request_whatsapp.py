"""Quotation request: WhatsApp confirm button after submitting, and on waiting requests in Thesis Update (simulated). Desktop and mobile."""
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

UID = '00000000-0000-4000-8000-0000000000a1'
SEED = """() => { const db = window.__fakeDb;
  Object.assign(db.profiles[0], { full_name: 'Dr Asha Rao', mobile: '9876543210', college: 'GMC', university: 'KUHS', course: 'MS Ophthalmology' });
  db.thesis_requests = [{ id: 'r-old', student_id: '""" + UID + """', service_type: 'Statistical analysis', thesis_topic: 'Old request', status: 'submitted', created_at: '2026-12-01T10:00:00Z' }];
  db.thesis_request_details = []; }"""
from urllib.parse import urlparse, parse_qs
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(390, 844, 'mobile'), (1366, 900, 'desktop')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true; (() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#submit'); page.wait_for_timeout(2500)
        check(page.locator('#requestWhatsapp').is_hidden(), f'[{dev}] no WhatsApp box before submitting')
        f = page.locator('#requestForm')
        f.locator('[name=service]').select_option(index=1); f.locator('[name=topic]').fill('OCT angiography in glaucoma')
        f.locator('button').last.click(); page.wait_for_timeout(2500)
        newreq = [r for r in page.evaluate('window.__fakeDb.thesis_requests') if r['thesis_topic'] == 'OCT angiography in glaucoma']
        check(newreq and 'Success' in page.inner_text('#requestSuccess'), f'[{dev}] request is submitted as before', page.inner_text('#requestSuccess'))
        a = page.locator('#requestWhatsapp a.wa-btn')
        check(page.locator('#requestWhatsapp').is_visible() and a.count() == 1 and 'Confirm on WhatsApp' in a.inner_text(), f'[{dev}] WhatsApp confirm button appears after submitting')
        href = a.get_attribute('href'); u = urlparse(href); text = parse_qs(u.query).get('text', [''])[0]
        check(u.netloc == 'wa.me' and u.path == '/918073658401' and a.get_attribute('target') == '_blank', f'[{dev}] button opens WhatsApp to the OcuEd number', href)
        check('Name: Dr Asha Rao' in text and 'Topic: OCT angiography in glaucoma' in text and ('Request ID: ' + newreq[0]['id']) in text and 'Service: ' in text, f'[{dev}] ready message has name, service, topic and request ID', text)
        if dev == 'mobile': page.locator('#requestWhatsapp').scroll_into_view_if_needed(); page.screenshot(path='/tmp/wa_submit.png')
        page.evaluate("window.__fakeDb.thesis_requests.forEach(r => { r.status = r.status || 'submitted'; })")
        page.evaluate("window.__fakeDb.thesis_requests.push({ id: 'r-quoted', student_id: '" + UID + "', service_type: 'Full Thesis Support', thesis_topic: 'Quoted one', status: 'quoted', quotation: 9000, created_at: '2026-12-02T10:00:00Z' })")
        page.goto('https://ocued.test/#updates'); page.wait_for_timeout(1000); page.evaluate("document.getElementById('myRequestsRefresh').click()"); page.wait_for_timeout(1500)
        cards = page.locator('.student-request')
        links = page.locator('.student-request a[href^="https://wa.me/918073658401"]')
        check(cards.count() == 3 and links.count() == 2 and page.locator('.student-request[data-status="quoted"] a[href^="https://wa.me"]').count() == 0 and 'Message OcuEd on WhatsApp' in links.first.inner_text(), f'[{dev}] waiting requests in Thesis Update have a WhatsApp link (not once quoted)', [cards.count(), links.count()])
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
