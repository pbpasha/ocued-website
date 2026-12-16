"""Statistics workspace: projects always load; Excel (.xlsx) master charts upload as CSV (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/statistics_excel.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML0 = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
HTML = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', HTML0)  # blob: downloads of the fake private CSV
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

FIX = ROOT / 'tests/browser/fixtures'
SEED = """() => { const db = window.__fakeDb;
  db.thesis_requests = [{ id: 'r1', student_id: 's1', status: 'in_progress', thesis_topic: 'RNFL', created_at: '2026-12-01' },
                        { id: 'r2', student_id: 's2', status: 'accepted', thesis_topic: 'Pterygium', created_at: '2026-12-02' }];
  db.production_projects = [{ id: 'pp1', request_id: 'r1', title: 'RNFL THICKNESS IN PAPILLEDEMA PATIENTS', status: 'active', created_at: '2026-12-01' },
                            { id: 'pp2', request_id: 'r2', title: 'Dry Eye Disease in Pterygium Patients', status: 'active', created_at: '2026-12-02' }]; }"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev, DELAY in [(1366, 900, 'desktop', 0), (390, 844, 'mobile', 0), (390, 844, 'mobile, slow admin check', 400)]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        # The admin check answers slowly, as when a phone reconnects: the page must still load its projects.
        page.add_init_script('window.__fakeAdminDelay = ' + str(DELAY))
        # Seed the fake database the moment it exists (before the app starts), like real data already on the server.
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#admin-tables-statistics'); page.wait_for_timeout(2500)
        opts = page.evaluate("() => [...document.querySelectorAll('#statsProject option')].map(o => o.textContent)")
        check(len(opts) == 3 and 'RNFL THICKNESS IN PAPILLEDEMA PATIENTS' in opts, f'[{dev}] production projects are listed when the page opens', opts)
        # Session refresh while the page is open (what a phone does on reconnect): the list stays loaded.
        page.evaluate("() => refreshAdminStatus(currentUser)"); page.wait_for_timeout(1200)
        check(page.locator('#statsProject option').count() == 3, f'[{dev}] the list survives a session refresh')
        page.select_option('#statsProject', 'pp1'); page.wait_for_timeout(500)
        f = page.locator('#statsUploadForm')
        # Excel with two sheets: the data sheet is picked, dates/decimals/formulas/booleans come through as text.
        f.locator('[name=file]').set_input_files(str(FIX / 'master-chart-excel.xlsx')); page.wait_for_timeout(1200)
        st = page.text_content('#statsStatus')
        check('Excel workbook read: 2 sheet' in st and 'Master chart' in st and page.is_visible('#statsSheet'), f'[{dev}] the workbook is read and the data sheet chosen', st)
        f.locator('[name=display_name]').fill('Excel master chart'); f.locator('[name=deidentified_attested]').check()
        page.evaluate("() => { window.__fakeUploads = []; }")
        page.click('#statsUpload'); page.wait_for_timeout(2000)
        up = page.evaluate("async () => { const u = (window.__fakeUploads || [])[0]; return u ? { path: u.path, type: u.file.type, text: await u.file.text() } : null; }")
        lines = (up or {}).get('text', '').strip().split('\r\n')
        check(up and up['path'].endswith('.csv') and up['type'] == 'text/csv', f'[{dev}] the Excel sheet is stored as a CSV', up and up['path'])
        check(lines[0] == 'study_code,age_years,sex,visit_date,iop_mmHg,cct_um,dry_eye,score,iop_x2', f'[{dev}] headings come from the first row', lines[:1])
        check(lines[1] == 'S001,42,F,2026-03-05,14.2,540,TRUE,0.3,28.4', f'[{dev}] values: date as YYYY-MM-DD, decimals as shown, formula results, TRUE/FALSE', lines[1:2])
        check(lines[3].startswith('S003,,F,2026-04-01,16,,TRUE,2,32') and len(lines) == 4, f'[{dev}] empty cells stay empty; 3 data rows', lines[3:])
        check('3 rows and 9 variables' in page.text_content('#statsStatus'), f'[{dev}] the upload reports rows and variables', page.text_content('#statsStatus'))
        # Run analysis (descriptive statistics) on the uploaded chart, then the sample-size calculator.
        page.evaluate("() => { const d = window.__fakeDb.production_datasets.at(-1); d.status = 'validated'; }")
        page.evaluate("() => document.getElementById('statsProject').dispatchEvent(new Event('change', { bubbles: true }))"); page.wait_for_timeout(900)
        page.locator('[data-stats-dataset]').first.click(); page.wait_for_timeout(900)
        page.select_option('#statsAnalysisType', index=0); page.wait_for_timeout(300)
        page.locator('#statsAnalysisForm button[type=submit]').click(); page.wait_for_timeout(1500)
        st = page.text_content('#statsStatus'); out = page.text_content('#statsAnalysisOutput') or ''
        check('FormData' not in st and 'Analysis calculated' in st and len(out.strip()) > 20, f'[{dev}] Run analysis works and shows a result', [st, out[:120]])
        page.locator('#statsSampleForm button[type=submit]').click(); page.wait_for_timeout(800)
        st2 = page.text_content('#statsStatus') or ''
        check('FormData' not in st2 and st2.strip() != '', f'[{dev}] the sample-size calculator answers (result or a clear message), no FormData error', st2)
        # Old .xls and a missing heading are refused with clear advice.
        f.locator('[name=file]').set_input_files(str(FIX / 'master-chart-old.xls')); f.locator('[name=display_name]').fill('Old'); f.locator('[name=deidentified_attested]').check()
        page.click('#statsUpload'); page.wait_for_timeout(800)
        check('Excel 97-2003 (.xls)' in page.text_content('#statsStatus'), f'[{dev}] an old .xls file gets "Save As .xlsx" advice', page.text_content('#statsStatus'))
        f.locator('[name=file]').set_input_files(str(FIX / 'master-chart-blank-heading.xlsx')); f.locator('[name=display_name]').fill('Blank'); f.locator('[name=deidentified_attested]').check()
        page.wait_for_timeout(600); page.click('#statsUpload'); page.wait_for_timeout(1000)
        check('needs a heading' in page.text_content('#statsStatus'), f'[{dev}] a column without a heading is refused', page.text_content('#statsStatus'))
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT statistics excel: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
