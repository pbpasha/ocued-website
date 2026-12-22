"""Thesis Studio in real Chrome with the site's CSP, a fake Supabase and FAKE AIs (no network, no keys, no cost):
thesis details and university rules (preset, AI reading, save), chapter tabs, Set up all chapters, Find references
(AI marks sentences -> PubMed papers -> tick -> saved in Vancouver style -> citation placed after the sentence),
generated front pages in FOT, university layout for Word/PDF, Statistics for this thesis, master chart template.
Existing Manual Thesis controls stay. Desktop and mobile.

Usage: python3 tests/browser/thesis_studio.py [output-dir]
"""
import re, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='ocued-studio-ts-')); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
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

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce', accept_downloads=True); page = ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: d.accept())
        serve(page); page.add_init_script(FAKE_FN)
        page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(2200)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '[data-manual-thesis-open]').click(); page.wait_for_timeout(1200)

        # ---- 0. Opening a project goes straight to the chapter tabs with AI buttons ----
        check(page.is_visible('#manualThesisChapterEditor') and page.is_visible('#tsChapterTabs') and page.is_visible('#tsAiRow'), f'[{dev}] opening a thesis shows the chapter tabs and AI buttons at once')
        check([x.strip() for x in page.locator('#tsAiRow button').all_inner_texts()] == ['AI: write this chapter', 'AI: improve the language', 'AI: add references', 'Save chapter', 'Save to Thesis Brain'], f'[{dev}] AI buttons under the tabs', page.locator('#tsAiRow button').all_inner_texts())
        check(not page.is_visible('#tsR_preset'), f'[{dev}] thesis details and rules are folded away until needed')
        # Save to Thesis Brain (Memory): the open chapter becomes an approved example
        page.click('#tsAiRow [data-ts-ai="remember"]'); page.wait_for_timeout(500)
        mem = page.evaluate("(window.__fakeDb.thesis_brain_items || []).filter(i => i.kind === 'example')")
        check(len(mem) == 1 and mem[0]['scope'] == 'writing' and mem[0]['title'].startswith('Introduction') and 'Glaucoma affects 3.5% of adults' in mem[0]['content'] and '<' not in mem[0]['content'],
              f'[{dev}] Save to Thesis Brain stores the chapter as plain text', mem)
        page.wait_for_timeout(800); page.screenshot(path=str(OUT / f'open-{dev}.png'), full_page=False)
        page.evaluate("document.querySelectorAll('#tsSettingsPanel details').forEach(d => d.open = true)")
        # ---- 1. Thesis details and university rules ----
        check(page.locator('#tsSettingsPanel').count() == 1 and page.locator('#manualThesisUploadForm').count() == 1, f'[{dev}] Thesis Studio panel added above the existing document upload')
        page.select_option('#tsR_preset', 'rguhs'); page.wait_for_timeout(100)
        check(page.input_value('#tsR_page_size') == 'A4' and page.input_value('#tsR_line_spacing') == '1.5' and 'Case Sheet Proforma' in page.input_value('#tsR_chapters'), f'[{dev}] RGUHS preset fills the checklist')
        page.fill('#tsRulesText', 'Demo University rules: A4 paper, left margin 1.5 inch, other margins 1 inch, Times New Roman 12, line spacing 1.5, Vancouver references, similarity below 10%.')
        page.click('#tsRulesAi'); page.wait_for_timeout(700)
        check(page.input_value('#tsR_chapters') == 'Introduction\nResults' and page.input_value('#tsR_preset') == 'custom' and page.evaluate('window.__pwned') is None, f'[{dev}] AI reads pasted rules into the checklist (as text only)', page.input_value('#tsR_chapters'))
        ai = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'rules_extract'][-1]
        check('Demo University rules' in ai['input']['text'], f'[{dev}] rules text sent to the AI help (Cloudflare only)')
        page.select_option('#tsR_preset', 'rguhs'); page.wait_for_timeout(100)
        for k, v in [('candidate', 'Dr Demo Resident'), ('guide_name', 'Dr Guide'), ('guide_designation', 'Professor'), ('institution', 'Demo Medical College'), ('place', 'Hubballi'),
                     ('degree_full', 'Master of Surgery in Ophthalmology'), ('hod_name', 'Dr Head'), ('principal_name', 'Dr Principal')]:
            page.fill('#tsD_' + k, v)
        page.click('#tsSaveSettings'); page.wait_for_timeout(500)
        page.locator('#tsSettingsPanel').scroll_into_view_if_needed(); page.screenshot(path=str(OUT / f'settings-{dev}.png'), full_page=False)
        saved = page.evaluate('window.__fakeDb.manual_thesis_projects[0].thesis_settings')
        check(saved['rules']['page_size'] == 'A4' and saved['details']['guide_name'] == 'Dr Guide' and saved['rules']['chapters'][0] == 'Abstract', f'[{dev}] details and rules saved to the project', saved)
        check(page.evaluate('window.OcuEdThesisLayout()')['page'] == 'A4', f'[{dev}] Word/PDF layout follows the saved rules')

        # ---- 2. Chapter tabs and Set up all chapters ----
        vis(page, '#manualThesisOpenEditor').click(); page.wait_for_timeout(1000)
        tabs = page.locator('#tsChapterTabs [data-ts-chapter]')
        names = tabs.all_inner_texts()
        check(names == ['Introduction', 'Results', 'Discussion'], f'[{dev}] one tab per chapter (archived chapters hidden)', names)
        page.locator('#tsChapterTabs [data-ts-chapter]', has_text='Results').click(); page.wait_for_timeout(400)
        check(page.input_value('#manualThesisChapterSelect') == 'c2' and 'n = 118 eyes' in page.inner_text('#manualThesisChapterBody') and 'active' in (page.get_attribute('#tsChapterTabs [data-ts-chapter="c2"]', 'class') or ''), f'[{dev}] a tab opens its chapter')
        before = page.evaluate('window.__fakeDb.manual_thesis_chapters.length')
        check((page.evaluate("document.getElementById('tsChapterTools').open")) == (dev == 'desktop'), f'[{dev}] chapter list folded away on phones, open on desktop')
        page.evaluate("document.getElementById('tsChapterTools').open = true")
        page.click('#tsSetupChapters'); page.wait_for_timeout(2500)
        titles = page.evaluate('window.__fakeDb.manual_thesis_chapters.filter(c => !c.archived_at).map(c => c.title)')
        check(page.evaluate('window.__fakeDb.manual_thesis_chapters.length') == before + 10 and 'Abstract' in titles and 'Case Sheet Proforma' in titles and titles.count('Introduction') == 1, f'[{dev}] missing chapters added in RGUHS order, none duplicated', titles)
        page.screenshot(path=str(OUT / f'editor-{dev}.png'), full_page=False)
        check(page.locator('#tsChapterTabs [data-ts-chapter]').count() == 13, f'[{dev}] tabs show every chapter', page.locator('#tsChapterTabs [data-ts-chapter]').count())

        # ---- 3. Find references ----
        page.locator('#tsChapterTabs [data-ts-chapter]', has_text='Introduction').click(); page.wait_for_timeout(400)
        page.click('#tsAiRow [data-ts-ai="refs"]'); page.wait_for_timeout(1500)
        page.locator('#tsRefFinder').scroll_into_view_if_needed(); page.screenshot(path=str(OUT / f'refs-{dev}.png'), full_page=False)
        res = page.inner_text('#tsFindResults')
        check('The prevalence in India is high.' in res and 'George R, Vijaya L. Prevalence of glaucoma in rural South India. Indian J Ophthalmol. 2010;58(3):183-9.' in res and page.evaluate('window.__pwned') is None, f'[{dev}] sentence needing a source shown with real PubMed papers in Vancouver style', res[:500])
        lit = page.evaluate('window.__litCalls[window.__litCalls.length-1]')
        check(lit['query']['q'] == 'glaucoma prevalence India', f'[{dev}] only the short search words go to PubMed')
        cp = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'citation_plan'][-1]
        check(any('prevalence in India' in t for t in cp['input']['paragraphs']) and not any('<' in t for t in cp['input']['paragraphs']), f'[{dev}] chapter sent as plain text paragraphs')
        page.click('[data-ts-pick="0:0"]'); page.check('#tsRefChecked')
        check(page.get_attribute('[data-ts-pick="0:0"]', 'aria-pressed') == 'true' and page.get_attribute('[data-ts-pick="0:1"]', 'aria-pressed') == 'false', f'[{dev}] one paper chosen with the existing button style')
        page.click('#tsAddRefs'); page.wait_for_timeout(800)
        refs = page.evaluate("window.__fakeDb.manual_thesis_references.filter(r => r.pmid === '20413921')")
        check(len(refs) == 1 and refs[0]['verification_status'] == 'verified' and 'PubMed PMID 20413921' in refs[0]['verification_note'] and refs[0]['authors'] == 'George R, Vijaya L', f'[{dev}] reference saved once, verified with a note', refs)
        html = page.inner_html('#manualThesisChapterBody')
        check(re.search(r'The prevalence in India is high\.<sup data-manual-cite="[0-9a-f-]+">', html) is not None, f'[{dev}] citation placed right after the sentence', html[:400])
        check('Tap “Save revision”' in page.inner_text('#tsFindStatus') or 'Save revision' in page.inner_text('#tsFindStatus'), f'[{dev}] nothing saved to the chapter until Save revision', page.inner_text('#tsFindStatus'))
        page.click('#manualThesisSaveChapter'); page.wait_for_timeout(800)
        c1 = page.evaluate("window.__fakeDb.manual_thesis_chapters.find(c => c.id === 'c1').content_html")
        check('high.<sup data-manual-cite=' in c1, f'[{dev}] saved chapter keeps the citation', c1[:300])

        # ---- 4. FOT front pages ----
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="fot"]').click(); page.wait_for_timeout(400)
        page.click('#manualThesisAssembleFot'); page.wait_for_timeout(2500)
        doc = page.locator('#manualThesisFotDocument')
        keys = page.evaluate("[...document.querySelectorAll('#manualThesisFotDocument [data-ts-front]')].map(x => x.dataset.tsFront)")
        check(keys[:4] == ['declaration', 'guide', 'hod', 'principal'] and 'copyright' in keys and 'abbreviations' in keys, f'[{dev}] front pages generated in the rules order', keys)
        t = doc.inner_text()
        check('MASTER OF SURGERY IN OPHTHALMOLOGY' in t and 'DR GUIDE' in t and 'DECLARATION BY THE CANDIDATE' in t and 'Seal and signature of the guide' in t, f'[{dev}] title page and certificates use the thesis details', t[:600])
        bib = page.inner_text('#manualThesisFotDocument .manual-thesis-bibliography') if page.locator('#manualThesisFotDocument .manual-thesis-bibliography').count() else ''
        check('George R, Vijaya L' in bib, f'[{dev}] the new reference is in the generated bibliography', bib[:300])
        check(page.locator('#manualThesisDocxExport').count() == 1 and page.locator('#manualThesisPrintFot').count() == 1, f'[{dev}] Word export and Print / Save PDF still there')
        if dev == 'desktop': page.screenshot(path=str(OUT / 'fot.png'), full_page=False)

        # ---- 5. Master chart and Statistics for this thesis ----
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        page.evaluate("() => { const c = window.__fakeDb.manual_thesis_chapters.find(x => x.title === 'Case Sheet Proforma'); c.content_html = '<p>Name :</p><p>Age :</p><p>Sex :</p><p>OP NO :</p><p>IOP :</p><p>IOP after 1 hour :</p>'; }")
        with page.expect_download() as dl:
            page.click('#tsMasterChart')
        path = dl.value.path(); csv = Path(path).read_text()
        check(csv.strip() == 'study_code,age,sex,iop,iop_after_1_hour', f'[{dev}] master chart template from the Case Sheet Proforma (no names or hospital numbers)', csv)
        page.click('#tsOpenStats'); page.wait_for_timeout(2500)
        sid = page.evaluate('window.__fakeDb.manual_thesis_projects[0].thesis_settings.stats_project_id')
        check(sid == '0b9e5a8e-1111-4222-8333-944455556666' and 'prod_create_research_project' in page.evaluate('window.__rpcCalls'), f'[{dev}] a Statistics project is created for the thesis and remembered')
        check(page.is_visible('#admin-tables-statistics') and page.input_value('#statsProject') == sid, f'[{dev}] Statistics opens with this thesis selected', page.input_value('#statsProject') if page.locator('#statsProject').count() else 'no select')
        check(page.locator('#statsAnalysisType option[value="friedman"]').count() == 1 and page.locator('#statsAnalysisType option[value="one_way_anova"]').count() == 1, f'[{dev}] the new tests are offered')
        # master chart made on the website
        page.evaluate("localStorage.clear(); localStorage.setItem('ocued-thesis-all-tools','1')"); page.evaluate("document.getElementById('statsProject').dispatchEvent(new Event('change',{bubbles:true}))"); page.wait_for_timeout(300)
        page.click('#tsMcFromProforma'); page.wait_for_timeout(800)
        cols = page.eval_on_selector_all('#tsMcGrid input[data-mc-col]', 'els => els.map(e => e.value)')
        check(cols[0] == 'study_code' and len(cols) >= 3 and not any(c in ('name', 'address', 'ip_no', 'op_no') for c in cols), f'[{dev}] master chart columns come from the Case Sheet Proforma, without names or hospital numbers', cols)
        page.click('#tsMcAddRow'); page.keyboard.type('45'); page.keyboard.press('Enter'); page.keyboard.type('52')
        page.wait_for_timeout(200)
        codes = page.eval_on_selector_all('#tsMcGrid input[data-mc-c="0"]', 'els => els.map(e => e.value)')
        check(codes == ['S001', 'S002'] and page.input_value('#tsMcGrid input[data-mc-r="1"][data-mc-c="1"]') == '52', f'[{dev}] Add patient gives study codes; Enter moves to the next patient', codes)
        page.fill('#tsMcGrid input[data-mc-col="1"]', 'Patient Name'); page.press('#tsMcGrid input[data-mc-col="1"]', 'Tab'); page.wait_for_timeout(200)
        check('identify the patient' in page.inner_text('#tsMcStatus') and page.input_value('#tsMcGrid input[data-mc-col="1"]') == cols[1], f'[{dev}] an identifying column name is refused')
        sw = lambda v: page.evaluate(f"(()=>{{const s=document.getElementById('statsProject');s.value='{v}';s.dispatchEvent(new Event('change',{{bubbles:true}}));}})()")
        sw(''); page.wait_for_timeout(300); empty = page.eval_on_selector_all('#tsMcGrid input[data-mc-c="0"]', 'els => els.length')
        sw(sid); page.wait_for_timeout(500)
        check(empty == 0 and page.eval_on_selector_all('#tsMcGrid input[data-mc-c="0"]', 'els => els.length') == 2 and 'S001' in page.evaluate("Object.values(localStorage).join()"), f'[{dev}] each project keeps its own draft on this device', empty)
        page.click('#tsMcSave'); page.wait_for_timeout(400)
        pasted = page.input_value('#statsPasteGrid'); nfiles = page.eval_on_selector('#statsUploadForm', 'f => f.elements.file.files.length')
        check(pasted.startswith('study_code\t') and 'S001\t45' in pasted and nfiles == 1 and 'tick' in page.inner_text('#tsMcStatus'), f'[{dev}] Save as dataset prepares the upload through the normal checks', [pasted[:80], nfiles])
        if dev == 'mobile': page.locator('#tsMcPanel').screenshot(path=str(OUT / 'masterchart-mobile.png'))
        # sample-size AI help
        page.fill('#tsSampleQuestion', 'Change in IOP 1 hour after Nd:YAG capsulotomy compared with baseline, prospective')
        page.click('#tsSampleAiGo'); page.wait_for_timeout(1200)
        f = lambda n: page.eval_on_selector('#statsSampleForm', f"f => f.elements['{n}'] ? f.elements['{n}'].value : null")
        check(page.input_value('#statsSampleMethod') == 'sample_size_paired_mean' and f('sd_difference') == '2.37' and f('difference') == '' and f('alpha') == '0.05' and f('power') == '0.80' and f('nonresponse') == '0.1',
              f'[{dev}] AI fills the calculator: method and values from the abstract; the difference is left for you', [page.input_value('#statsSampleMethod'), f('sd_difference'), f('difference')])
        t = page.inner_text('#tsSampleAiOut')
        check('the SD of the change was 2.37 mmHg' in t and 'You decide' in t and 'Minimum difference to detect' in t, f'[{dev}] each value shows the quote and paper; missing values are named', t[:400])
        ss = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'sample_size_help'][-1]
        check(len(ss['input']['sources']) >= 1 and all(x.get('abstract') for x in ss['input']['sources']), f'[{dev}] only papers with abstracts are sent')
        page.fill('#statsSampleForm [name=difference]', '1'); page.click('#statsSampleForm button[type=submit]'); page.wait_for_timeout(400)
        check('Required sample size' in page.inner_text('#statsSampleOutput') and 'SDdiff = 2.37' in page.input_value('#statsSampleMethodsText'), f'[{dev}] OcuEd calculates and writes the Methods paragraph', page.inner_text('#statsSampleOutput')[:200])
        if dev == 'mobile': page.screenshot(path=str(OUT / 'stats-mobile.png'), full_page=False)

        # ---- 6. A new, empty thesis opens with every heading as a tab ----
        page.evaluate("() => { window.__fakeDb.manual_thesis_projects.push({ id: '00000000-0000-4000-8000-000000000999', title: 'Empty thesis', status: 'planning', thesis_settings: {}, created_at: new Date().toISOString() }); }")
        page.evaluate("() => showPage('admin-manual-thesis')"); page.wait_for_timeout(1200)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        page.evaluate("() => loadManualThesis()"); page.wait_for_timeout(600)
        page.locator('[data-manual-thesis-open="00000000-0000-4000-8000-000000000999"] >> visible=true').first.click(); page.wait_for_timeout(4500)
        tabs2 = page.locator('#tsChapterTabs [data-ts-chapter]').all_inner_texts()
        check(tabs2[:3] == ['Abstract', 'Introduction', 'Aims and Objectives'] and len(tabs2) == 13 and page.is_visible('#manualThesisChapterBody'), f'[{dev}] empty thesis: all 13 headings created as tabs, editor open', tabs2)
        check(not errs, f'[{dev}] no page errors', errs[:3])
        check(not csp, f'[{dev}] nothing blocked by the CSP', csp[:3])
        ctx.close()
    browser.close()
print(f'RESULT thesis studio browser: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
