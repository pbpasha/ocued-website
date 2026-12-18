"""Student document upload: attach on Submit Thesis, add/replace on Thesis Update, admin sees and downloads it
(simulated, fake Supabase; storage privacy is enforced by the thesis-intake bucket policies, tested in RLS).

Usage: python3 tests/browser/student_document_upload.py
"""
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
def mk(tmp, name, size):
    pth = tmp / name; pth.write_bytes(b'%PDF-1.4\n' + b'x' * size); return str(pth)
import tempfile
tmp = Path(tempfile.mkdtemp())
pdf = mk(tmp, 'My Synopsis (final).pdf', 5000); docx = mk(tmp, 'guidelines.docx', 3000); bad = mk(tmp, 'photo.exe', 100); big = mk(tmp, 'huge.pdf', 21 * 1024 * 1024)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(390, 844, 'mobile'), (1366, 900, 'desktop')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true; (() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#submit'); page.wait_for_timeout(2500)
        f = page.locator('#requestForm')
        check(f.locator('[name=attachment]').is_enabled() and 'stored privately' in page.inner_text('#attachmentUnavailable'), f'[{dev}] upload field is enabled with privacy note')
        f.locator('[name=service]').select_option(index=1); f.locator('[name=topic]').fill('OCT angiography in glaucoma')
        f.locator('[name=attachment]').set_input_files(bad); f.locator('button').last.click(); page.wait_for_timeout(800)
        check('PDF, Word, Excel' in page.inner_text('#requestSuccess') and len(page.evaluate('window.__fakeDb.thesis_requests')) == 1, f'[{dev}] wrong file type refused before anything is sent', page.inner_text('#requestSuccess'))
        f.locator('[name=attachment]').set_input_files(big); f.locator('button').last.click(); page.wait_for_timeout(800)
        check('20 MB' in page.inner_text('#requestSuccess'), f'[{dev}] files over 20 MB refused')
        f.locator('[name=attachment]').set_input_files(pdf); f.locator('button').last.click(); page.wait_for_timeout(2500)
        msg = page.inner_text('#requestSuccess')
        ups = page.evaluate('(window.__fakeUploads || []).map(u => u.path)')
        det = page.evaluate('window.__fakeDb.thesis_request_details')
        newreq = [r for r in page.evaluate('window.__fakeDb.thesis_requests') if r['thesis_topic'] == 'OCT angiography in glaucoma']
        check(newreq and 'uploaded securely' in msg, f'[{dev}] request submitted with document', msg)
        check(len(ups) == 1 and ups[0].startswith(UID + '/' + newreq[0]['id'] + '/') and ups[0].endswith('My Synopsis final.pdf'), f'[{dev}] stored in the student\'s own private folder for that request', ups)
        check(len(det) == 1 and det[0]['document_path'] == ups[0] and det[0]['student_id'] == UID, f'[{dev}] document linked to the request', det)
        page.evaluate("showPage('updates')"); page.wait_for_timeout(1500)
        card = page.locator(f'.student-request[data-request="{newreq[0]["id"]}"]')
        check('My Synopsis final.pdf' in card.inner_text() and card.locator('[data-intake-open]').count() == 1, f'[{dev}] Thesis Update shows the document with Download', card.inner_text()[:200])
        old = page.locator('.student-request[data-request="r-old"]')
        check('No document attached' in old.inner_text(), f'[{dev}] older request offers an upload')
        check(old.locator('.intake-pick').is_visible() and 'Upload a document' in old.inner_text(), f'[{dev}] clear "Upload a document" button')
        old.locator('input[type=file]').set_input_files(docx); page.wait_for_timeout(2000)
        check('uploaded securely' in page.inner_text('#myRequestsStatus') and 'guidelines.docx' in page.locator('.student-request[data-request="r-old"]').inner_text(), f'[{dev}] add a document to an existing request', page.inner_text('#myRequestsStatus'))
        card = page.locator(f'.student-request[data-request="{newreq[0]["id"]}"]')
        card.locator('input[type=file]').set_input_files(docx); page.wait_for_timeout(2000)
        det = {d['request_id']: d['document_path'] for d in page.evaluate('window.__fakeDb.thesis_request_details')}
        check(det[newreq[0]['id']].endswith('guidelines.docx') and len(det) == 2, f'[{dev}] choosing a file uploads at once; replace keeps one document per request', det)
        notes = [m['body'] for m in page.evaluate('window.__fakeDb.thesis_messages || []') if m.get('sender_role') == 'student']
        check(any('Uploaded a document: My Synopsis (final).pdf' in n for n in notes) and any('Replaced the document with: guidelines.docx' in n for n in notes), f'[{dev}] a note appears in the message thread for each upload', notes)
        page.evaluate("window.openIntakeDocument = (path) => { window.__opened = path; }")
        page.locator('.student-request[data-request="r-old"] [data-intake-open]').click(); page.wait_for_timeout(600)
        opened = page.evaluate('window.__opened')
        check(opened and opened.endswith('guidelines.docx'), f'[{dev}] Download opens the private file', opened)
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    # admin view
    ctx = browser.new_context(viewport={'width': 1366, 'height': 900}); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
    page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); x.thesis_request_details = [{ request_id: "r-old", student_id: "s1", document_path: "s1/r-old/1734000000000-Synopsis.pdf" }]; } }); })()')
    page.goto('https://ocued.test/#admin'); page.wait_for_timeout(2500)
    page.locator('#admin [data-admin-tab="requests"]').first.click(); page.wait_for_timeout(1500)
    txt = page.inner_text('#adminRequestsList')
    check('student document' in txt.lower() and 'Synopsis.pdf' in txt and page.locator('#adminRequestsList [data-intake-open]').count() == 1, '[admin] request shows the student document with Download', txt[:300])
    page.evaluate("showPage('admin-thesis')"); page.wait_for_timeout(1500)
    page.select_option('#atRequest', 'r-old'); page.wait_for_timeout(1500)
    at = page.inner_text('#atSummary')
    check('synopsis.pdf' in at.lower() and page.locator('#atSummary [data-intake-open]').count() == 1, '[admin] Student Messages page shows the document with Download', at[-200:])
    check(not errs, '[admin] no page errors', errs)
    browser.close()
print(f'RESULT student document upload: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
