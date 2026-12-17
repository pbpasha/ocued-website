"""Statistics workspace: graphs for the thesis, drawn from the master chart and saved to Figures (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/statistics_charts.py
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
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#admin-tables-statistics'); page.wait_for_timeout(2200)
        page.select_option('#statsProject', 'pp1'); page.wait_for_timeout(500)
        f = page.locator('#statsUploadForm')
        f.locator('[name=file]').set_input_files(str(FIX / 'master-chart-graphs.xlsx')); page.wait_for_timeout(1000)
        f.locator('[name=display_name]').fill('Graph test chart'); f.locator('[name=deidentified_attested]').check()
        page.click('#statsUpload'); page.wait_for_timeout(2000)
        page.evaluate("() => { const db = window.__fakeDb; db.production_datasets.at(-1).status = 'validated'; (db.production_dataset_variables || []).forEach(v => { if (v.variable_name === 'study_code') v.role = 'identifier'; }); }")
        page.evaluate("() => document.getElementById('statsProject').dispatchEvent(new Event('change', { bubbles: true }))"); page.wait_for_timeout(900)
        page.locator('[data-stats-dataset]').last.click(); page.wait_for_timeout(1000)
        kinds = {'bar': {'x': 'Sex'}, 'cluster': {'x': 'MFS Grade', 'g': 'Sex'}, 'pie': {'x': 'MFS Grade'}, 'hist': {'y': 'CCT (um)'},
                 'box': {'y': 'IOP (mmHg)', 'g': 'Sex'}, 'meansd': {'y': 'IOP (mmHg)', 'g': 'MFS Grade'}, 'scatter': {'x': 'CCT (um)', 'y': 'IOP (mmHg)'}}
        for kind, sel in kinds.items():
            page.select_option('#statsChartType', kind); page.wait_for_timeout(300)
            for name, val in sel.items(): page.select_option(f'#statsChartFields [name={name}]', val)
            page.locator('#statsChartForm button[type=submit]').click(); page.wait_for_timeout(1300)
            st = page.text_content('#statsChartStatus') or ''
            painted = page.evaluate("() => { const c = document.getElementById('statsChartCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] < 200 || d[i+1] < 200 || d[i+2] < 200) n++; return n; }")
            check('Graph drawn' in st and painted > 300 and page.is_visible('#statsChartCanvas'), f'[{dev}] {kind} graph is drawn', [st, painted])
            if dev == 'desktop': page.locator('#statsChartCanvas').screenshot(path=f'/tmp/chart_{kind}.png')
        # Save the last graph (scatter) to Figures.
        page.evaluate("() => { window.__fakeUploads = []; }")
        page.fill('#statsChartCaption', 'Correlation between CCT and IOP (n = 60).'); page.click('#statsChartSave'); page.wait_for_timeout(1500)
        st = page.text_content('#statsChartStatus') or ''
        saved = page.evaluate("() => { const r = (window.__fakeDb.production_illustrations || []).at(-1), v = (window.__fakeDb.production_illustration_versions || []).at(-1), u = (window.__fakeUploads || []).at(-1); return { r, v, path: u && u.path, type: u && u.file.type, size: u && u.file.size }; }")
        r = saved['r'] or {}
        check('Saved as Figure' in st and r.get('project_id') == 'pp1' and r.get('asset_kind') == 'graph' and r.get('rights_status') == 'original_work' and r.get('deidentified') is True,
              f'[{dev}] the graph is saved to Figures as an original, de-identified draft', [st, r])
        check(saved['type'] == 'image/png' and (saved['size'] or 0) > 20000 and saved['v'] and saved['v'].get('storage_path') == saved['path'], f'[{dev}] the PNG is uploaded and versioned', saved)
        check('Graph test chart' in (r.get('source_citation') or '') and 'Correlation between CCT and IOP' in (r.get('caption') or ''), f'[{dev}] caption and data source are recorded', r.get('source_citation'))
        with page.expect_download() as dl: page.click('#statsChartDownload')
        check(dl.value.suggested_filename.endswith('.png'), f'[{dev}] Download PNG works', dl.value.suggested_filename)
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT statistics charts: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
