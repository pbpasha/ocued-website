"""Admin data backup: the Download backup button produces a valid Excel workbook and a complete JSON file
(simulated, fake Supabase signed in as an administrator; students are blocked by the database, tested in RLS).

Usage: python3 tests/browser/admin_backup.py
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

SEED = """() => { const db = window.__fakeDb;
  db.profiles.push({ id: 's1', full_name: 'Dr Asha <Rao> & Co', email: 'asha@ocued.test', mobile: '9876543210', college: 'GMC' });
  db.thesis_requests = [{ id: 'r1', student_id: 's1', service_type: 'Full thesis support', thesis_topic: 'Dry eye in pterygium', status: 'quoted', quotation: 25000, created_at: '2026-12-10T10:00:00Z' }];
  db.thesis_messages = [{ id: 'm1', request_id: 'r1', sender_role: 'student', body: 'नमस्ते — unicode ✓ "quotes"\\nnew line', created_at: '2026-12-11T10:00:00Z' }];
  db.payments = [{ id: 'p1', request_id: 'r1', amount: 4000, status: 'received' }];
  db.digest_posts = [{ id: 'd1', title: 'Long', category: 'Clinical Pearls', body: 'x'.repeat(40000), published: true }]; }"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, accept_downloads=True); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#admin'); page.wait_for_timeout(2500)
        page.click('#backupFold > summary')
        check(page.locator('#backupDownload').is_visible(), f'[{dev}] Data backup panel on the admin Overview')
        files = {}
        page.on('download', lambda d: files.__setitem__(d.suggested_filename, d.path()))
        page.locator('#backupDownload').click(); page.wait_for_timeout(4000); page.locator('#backupDownloadJson').click(); page.wait_for_timeout(2500)
        names = sorted(files)
        check(len(names) == 2 and names[0].endswith('.json') and names[1].endswith('.xlsx') and all(n.startswith('OcuEd-backup-') for n in names), f'[{dev}] downloads an Excel and a JSON file', names)
        st = page.inner_text('#backupStatus')
        check('backup (.json) downloaded' in st, f'[{dev}] success message', st)
        if len(names) == 2:
            data = json.loads(Path(files[names[0]]).read_text())
            check(data['tables']['thesis_requests'][0]['thesis_topic'] == 'Dry eye in pterygium' and len(data['tables']['digest_posts'][0]['body']) == 40000,
                  f'[{dev}] JSON is complete (no shortening)')
            check('नमस्ते' in data['tables']['thesis_messages'][0]['body'], f'[{dev}] JSON keeps unicode')
            raw = Path(files[names[1]]).read_bytes()
            z = zipfile.ZipFile(io.BytesIO(raw)); check(z.testzip() is None, f'[{dev}] xlsx is a valid zip (CRCs correct)')
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(raw))
            check(wb.sheetnames[:4] == ['About this backup', 'Students', 'Thesis requests', 'Request details'], f'[{dev}] sheets in reading order', wb.sheetnames[:6])
            ws = wb['Students']; hdr = [c.value for c in ws[1]]
            vals = [r for r in ws.iter_rows(min_row=2, values_only=True)]
            check('full_name' in hdr and any('Dr Asha <Rao> & Co' in [str(x) for x in r] for r in vals), f'[{dev}] Students sheet has escaped special characters correctly', hdr)
            pay = wb['Payments']; check(pay.cell(2, [c.value for c in pay[1]].index('amount') + 1).value == 4000, f'[{dev}] numbers stay numbers in Excel')
            dig = wb['Daily digest']; body = dig.cell(2, [c.value for c in dig[1]].index('body') + 1).value
            check(len(body) < 32767 and 'shortened for Excel' in body, f'[{dev}] long text shortened within Excel cell limit', len(body))
            msg = wb['Messages']; mb = msg.cell(2, [c.value for c in msg[1]].index('body') + 1).value
            check('नमस्ते' in mb and 'new line' in mb, f'[{dev}] Excel keeps unicode and line breaks', mb)
            about = [r for r in wb['About this backup'].iter_rows(min_row=2, values_only=True)]
            check(any('Students (profiles)' in str(r[0]) for r in about), f'[{dev}] About sheet lists row counts per table')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT admin backup: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
