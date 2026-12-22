"""Simple thesis view in real Chrome (fake Supabase and fake AI): details and blanks, Results from a master chart,
automatic references, text styles, Word download, and the short admin dashboard. Phone and desktop.

Usage: python3 tests/browser/thesis_easy.py [output-dir]
"""
import csv, random, re, sys, tempfile, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='ocued-easy-')); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text().replace('connect-src ', 'connect-src blob: data: ').replace('img-src ', 'img-src blob: '))   # the fake storage hands out blob: pictures
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'}
results = []
def check(ok, name, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:500]))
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

FAKE_FN = r"""(() => {
  const EVIL = '<img src=x onerror="window.__pwned=1">';
  window.__aiCalls = []; window.__litCalls = []; window.__rpcCalls = [];
  const R = {
    citation_plan: i => ({ items: i.paragraphs.flatMap((p, k) => /prevalence in India is high/.test(p) ? [{ paragraph: k, sentence: 'The prevalence in India is high.', query: 'glaucoma prevalence India' }] : []) }),
    sample_size_help: i => ({ method: 'sample_size_paired_mean', why: 'Same eyes before and after the laser', alpha: '0.05', power: '0.80', nonresponse: 0.1,
      values: i.sources.length ? [{ field: 'sd_difference', value: 2.37, source: 'S1', quote: 'the SD of the change was 2.37 mmHg', citation: '' }] : [], missing: ['difference'], needs_decision: ['Choose the smallest IOP rise worth detecting'] }),
    rules_extract: i => ({ university: 'Demo University', page_size: 'A4', margin_left_in: 1.5, margin_right_in: 1, margin_top_in: 1, margin_bottom_in: 1, font: 'Times New Roman', font_size_pt: 12, line_spacing: 1.5,
      citation_style: 'Vancouver', similarity_limit_percent: 10, front_pages: ['Title page', 'Declaration by the candidate', 'Certificate by the guide'], chapters: ['Introduction', 'Results'], word_limits: [], other_rules: ['Bind in black ' + EVIL] }),
  };
  const fns = {
    'orie-ai': b => { window.__aiCalls.push(b); if (b.ai_opt_in !== true || b.task !== 'assist' || b.provider !== 'auto') return { __error: { status: 400, error: 'bad request' } };
      return { provider: 'workers_ai', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', kind: b.stage, result: R[b.stage](b.input), warnings: [] }; },
    'orie-literature': b => { window.__litCalls.push(b); return { status: 'complete', groups: [
      { publication_ids: ['p1'], records: [{ provider: 'pubmed', metadata: { title: 'Prevalence of glaucoma in rural South India', authors: [{ family: 'George', given: 'Ronnie' }, { family: 'Vijaya', given: 'Lingam' }], journal: 'Indian J Ophthalmol', year: 2010, volume: '58', issue: '3', pages: '183-9', pmid: '20413921', doi: '10.4103/0301-4738.62641', abstract: 'Mean IOP rose after laser; the SD of the change was 2.37 mmHg in 50 eyes.' } }] },
      { publication_ids: ['p2'], records: [{ provider: 'pubmed', metadata: { title: 'Another glaucoma paper ' + EVIL, authors: [{ family: 'Kim', given: 'A' }], journal: 'J Glaucoma', year: 2019, pmid: '30000001' } }] }] }; },
  };
  const wrap = sb => { const orig = sb.createClient; sb.createClient = (...a) => { const c = orig(...a); const inv = c.functions.invoke; const rpc = c.rpc;
    c.rpc = async (name, args) => { window.__rpcCalls.push(name); if (name === 'prod_create_research_project') { const id = '0b9e5a8e-1111-4222-8333-944455556666'; window.__fakeDb.production_projects = (window.__fakeDb.production_projects || []).concat([{ id, request_id: null, title: args.p_title, status: 'active', project_origin: 'admin_research', created_at: new Date().toISOString() }]); return { data: id, error: null }; } return rpc(name, args); };
    c.functions = { invoke: async (name, opts) => { const f = fns[name]; if (!f) return inv(name, opts); await new Promise(r => setTimeout(r, 20)); const r = f(opts.body);
      if (r.__error) return { data: null, error: Object.assign(new Error('x'), { context: { status: r.__error.status, json: async () => ({ error: r.__error.error }) } }) };
      return { data: r, error: null }; } }; return c; }; return sb; };
  let v; Object.defineProperty(window, 'supabase', { configurable: true, get() { return v; }, set(x) { v = wrap(x); } });
  let d; Object.defineProperty(window, '__fakeDb', { configurable: true, get() { return d; }, set(x) { d = x; x.manual_thesis_projects[0].thesis_settings = {}; } });
})()"""

random.seed(3)
CHART = OUT / 'master-chart.csv'
with open(CHART, 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['Study code', 'Patient name', 'Age', 'Sex', 'Eye', 'Cataract type', 'CCT before (µm)', 'CCT day 1', 'CCT 4 weeks', 'CCT 8 weeks', 'ECD before', 'ECD 8 weeks'])
    for i in range(40):
        c, e = random.gauss(522, 25), random.gauss(2500, 250)
        w.writerow([f'S{i:03}', f'Secret Person {i}', random.randint(45, 82), random.choice('MF'), random.choice(['RE', 'LE']), random.choice(['Nuclear', 'Cortical', 'Mixed']), *[round(x) for x in (c, c + random.gauss(55, 12), c + random.gauss(12, 6), c + random.gauss(3, 5), e, e * random.gauss(.88, .03))]])
db = lambda page, x: page.evaluate('window.__fakeDb.' + x)
def wait_text(page, sel, text):
    page.wait_for_function('([s, t]) => { const e = document.querySelector(s); return e && e.textContent.includes(t); }', arg=[sel, text], timeout=20000)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for dev, width in (('mobile', 390), ('desktop', 1280)):
        page = browser.new_context(viewport={'width': width, 'height': 844}, accept_downloads=True).new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e))); page.on('dialog', lambda d: d.accept())
        page.add_init_script('window.__easyThesis = true;'); page.add_init_script(FAKE_FN); serve(page)
        page.goto('https://ocued.test/#admin'); page.wait_for_timeout(1800); page.screenshot(path=str(OUT / f'dashboard-{dev}.png'), full_page=True)
        check(page.inner_text('#adminHeading') == 'Dashboard' and not page.is_visible('#ocuedIntelligencePanel') and not page.is_visible('#backupDownload') and page.is_visible('#admin .qa-list'), f'[{dev}] dashboard is short; health and backup are folded')
        page.evaluate("""window.__fakeDb.manual_thesis_chapters.find(c => c.id === 'c3').content_html += '<p>The study ran in [data needed: study period]. Mean loss was [data needed]%.</p><p>[data needed: confirm the criteria]</p>'""")
        page.evaluate("document.querySelector('#adminNav [data-page=admin-manual-thesis]').click()"); page.wait_for_timeout(1200)
        check(page.is_visible('#ezNew') and not page.is_visible('#manualThesisProjectForm') and not page.is_visible('#admin-manual-thesis > .tabbar'), f'[{dev}] thesis page opens on the list')
        page.click('[data-ez=new]'); check(page.is_visible('#manualThesisTitle') and not page.is_visible('#manualThesisNotes'), f'[{dev}] New thesis asks only the basics'); page.click('[data-ez=new]')
        vis(page, '[data-manual-thesis-open]').click(); page.wait_for_selector('[data-ez-chapter]'); page.wait_for_timeout(700); page.screenshot(path=str(OUT / f'thesis-{dev}.png'), full_page=True)
        check(page.locator('#ezHome .ez-step').count() == 5 and not page.is_visible('#manualThesisUploadForm') and not page.is_visible('#manualThesisChapterEditor') and page.locator('text=Search ORIE literature by >> visible=true').count() == 0, f'[{dev}] one page with five steps, nothing else')
        # 1 details and blanks
        page.click('[data-ez=details]'); page.wait_for_selector('#ez_gap_2'); page.fill('#ez_guide_name', 'Dr Guide'); page.fill('#ez_gap_0', 'Jan 2024 <b>to</b> Dec 2025'); page.check('#ez_gap_2'); page.click('#ezDetailsForm [type=submit]'); wait_text(page, '#manualThesisNotice', 'Saved. 2 blanks')
        c3 = db(page, "manual_thesis_chapters.find(c => c.id === 'c3')")
        check('ran in Jan 2024 &lt;b&gt;to&lt;/b&gt; Dec 2025. Mean loss was [data needed]%' in c3['content_html'] and 'confirm the criteria' not in c3['content_html'] and c3['version_no'] == 2, f'[{dev}] blanks filled as text, note removed, new version saved', c3)
        st = db(page, 'manual_thesis_projects[0].thesis_settings'); check(st['details']['guide_name'] == 'Dr Guide' and st['rules']['preset'] == 'rguhs', f'[{dev}] details and RGUHS format saved')
        # 3 results
        page.set_input_files('#ezFile', str(CHART)); page.wait_for_selector('[data-ez=saveresults]'); page.screenshot(path=str(OUT / f'results-{dev}.png'), full_page=True)
        page.click('[data-ez=saveresults]'); wait_text(page, '#manualThesisNotice', 'Results chapter saved')
        c2 = db(page, "manual_thesis_chapters.find(c => c.id === 'c2').content_html")
        check(c2.count('<table') == 6 and c2.count('data-manual-asset-id') == 6 and 'Secret' not in c2 and 'p &lt; 0.001' in c2 and 'cell loss at 8 weeks' in c2, f'[{dev}] Results chapter: 6 tables, 6 graphs, no names', c2[:300])
        # 4 references
        page.click('[data-ez=refs]'); wait_text(page, '#ezRefStatus', '1 reference added')
        new = [r for r in db(page, 'manual_thesis_references') if r.get('pmid') == '20413921']
        check(len(new) == 1 and new[0]['verification_status'] == 'partially_verified' and 'Nobody has yet read' in new[0]['verification_note'], f'[{dev}] reference added from PubMed and honestly labelled', new)
        check(new and new[0]['id'] in db(page, "manual_thesis_chapters.find(c => c.id === 'c1').content_html"), f'[{dev}] citation placed in the chapter')
        page.click(f'[data-ez-unref="{new[0]["id"]}"]'); wait_text(page, '#ezRefStatus', 'Removed'); check(new[0]['id'] not in db(page, "manual_thesis_chapters.find(c => c.id === 'c1').content_html"), f'[{dev}] Remove takes the citation out')
        # 2 chapter with its own font and size
        page.click('[data-ez-chapter=c3]'); page.wait_for_timeout(900); page.screenshot(path=str(OUT / f'chapter-{dev}.png'), full_page=True)
        check(page.inner_text('#tsChapterTabs a.active') == 'Discussion' and page.locator('text=Write with ChatGPT >> visible=true').count() == 0 and page.is_visible('#manualThesisChapterBody') and page.is_visible('#manualThesisSaveChapter') and not page.is_visible('#manualThesisInsertFigure') and not page.is_visible('#manualThesisChapterSelect'), f'[{dev}] chapter shows text, formatting and Save only')
        page.evaluate("""() => { const p = document.querySelector('#manualThesisChapterBody p'), r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); manualThesisRememberSelection(); }""")
        page.select_option('#manualThesisTextSize', '16'); page.select_option('#manualThesisTextFont', 'Arial'); page.click('[data-manual-command=justifyCenter]'); page.click('#manualThesisSaveChapter'); wait_text(page, '#manualThesisNotice', 'Chapter saved')
        c3 = db(page, "manual_thesis_chapters.find(c => c.id === 'c3').content_html"); check('font-size:16pt' in c3 and 'font-family:Arial' in c3 and 'text-align:center' in c3, f'[{dev}] font, size and alignment are saved', c3)
        page.click('[data-ez=back]'); page.wait_for_selector('#ezStyle'); page.wait_for_timeout(500)
        # 5 style and Word
        page.click('#ezStyle > summary'); page.select_option('#ezs_font', 'Georgia'); wait_text(page, '#ezStyleStatus', 'Saved'); page.select_option('#ezs_head', '18'); page.wait_for_timeout(300)
        for border in ('true', 'false'):
            page.select_option('#ezs_border', border); page.wait_for_timeout(400)
            with page.expect_download() as dl: page.click('[data-ez=word]')
            f = OUT / f'thesis-{dev}-{border}.docx'; dl.value.save_as(f); z = zipfile.ZipFile(f); doc, sty = z.read('word/document.xml').decode(), z.read('word/styles.xml').decode()
            check(('w:pgBorders' in doc and 'upperRoman' in doc) == (border == 'true'), f'[{dev}] blue border {"on" if border == "true" else "off"} as chosen')
            page.wait_for_timeout(300)
        # Graphs are far wider in pixels than the page: each must be fitted to the text width (8306 twips on this A4 layout) with its shape kept.
        ext = [(int(a), int(b)) for a, b in re.findall(r'<wp:extent cx="(\d+)" cy="(\d+)"', doc) if int(a) > 100000]
        check(len(ext) == 6 and all(4000000 < a <= 8306 * 635 and abs(a / b - 1.5) < .01 for a, b in ext), f'[{dev}] the six graphs are in the Word file and fit the page', ext)
        check('w:ascii="Georgia"' in sty and '<w:sz w:val="36"/>' in sty and 'w:ascii="Arial"' in doc and '<w:sz w:val="32"/>' in doc and 'w:val="superscript"' in doc and 'w:highlight w:val="yellow"' in doc and 'Secret' not in doc, f'[{dev}] Word file has the chosen styles, raised citation numbers and yellow blanks')
        page.screenshot(path=str(OUT / f'after-{dev}.png'), full_page=True)
        page.click('#ezToggle'); page.wait_for_timeout(400); check(page.is_visible('#admin-manual-thesis > .tabbar') and page.inner_text('#ezToggle') == 'Simple view', f'[{dev}] Show all tools brings the full screens back'); page.click('#ezToggle'); page.wait_for_timeout(400); check(page.is_visible('#ezHome'), f'[{dev}] and Simple view returns')
        check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'[{dev}] nothing runs off the screen'); check(not errors, f'[{dev}] no script errors', errors)
print(f'RESULT thesis easy browser: {sum(results)} passed, {len(results) - sum(results)} failed'); sys.exit(0 if all(results) else 1)
