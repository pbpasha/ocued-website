"""AI help on the admin pages in real Chrome with the site's CSP, a fake Supabase and FAKE AIs (no network,
no keys, no cost): thesis selection plan, chapter draft / polish / selected-text polish / undo / similarity,
reference list -> lookup -> Vancouver, AI final review, statistics test suggestion and interpretation.
Existing pages keep working (nothing removed). Desktop and mobile.

Usage: python3 tests/browser/orie_assist.py [output-dir]
"""
import re, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='ocued-assist-')); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'}
results = []
def check(ok, name, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:400]))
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
  window.__aiCalls = [];
  const R = {
    selection_plan: i => ({ titles: ['Dry eye after phacoemulsification ' + EVIL, 'Tear film changes after cataract surgery'], research_question: 'Does dry eye worsen after phaco?',
      pico: { population: 'Adults having phaco', intervention: 'Phaco', comparison: 'Pre-operative', outcome: 'OSDI, TBUT' }, literature_gap: 'Few Indian data', novelty: 'Local data',
      objectives: ['Measure TBUT', 'Measure OSDI'], suggested_design: 'Prospective cohort', study_population: 'OPD patients', inclusion: 'Age > 40', exclusion: 'Prior dry eye',
      sample_size_notes: 'Use the paired-means formula with the TBUT SD', statistical_plan: 'Paired t-test', feasibility: { clinical: 'Good', sample_access: 'High volume', time: '18 months', resources: 'Slit lamp', ethics: 'IEC needed' }, sources: ['S1'] }),
    chapter_draft: i => ({ paragraphs: ['## Background', 'Glaucoma is a leading cause of irreversible blindness [S1].', 'In this study [data needed: number of eyes] were examined. ' + EVIL], sources: ['S1'] }),
    text_polish: i => ({ paragraphs: i.paragraphs.map(p => p.replace('Teh', 'The').replace('was good', 'were good')), unchanged: [] }),
    references_parse: i => ({ references: [{ authors: 'Tham YC, Li X', title: 'Global prevalence of glaucoma', journal: 'Ophthalmology', year: '2014', doi: '10.1016/j.ophtha.2014.05.013' },
      { authors: 'Foster PJ', title: 'The definition of glaucoma', journal: 'Br J Ophthalmol', year: '2002' }] }),
    originality_review: i => ({ items: [{ index: 0, risk: 'high', advice: 'Rewrite in your own words and cite', rewrite: '' }] }),
    thesis_review: i => ({ overall: 'Generally complete ' + EVIL, issues: [{ chapter: 'Results', severity: 'high', issue: 'Eye count differs from Methods', suggestion: 'Make them match' }] }),
    stats_recommend: i => ({ recommendations: [{ test: 'Paired t-test', why: 'Same eyes before and after', assumptions: 'Normal differences', alternative: 'Wilcoxon signed-rank' }], note: 'One eye per patient.' }),
    stats_explain: i => ({ paragraph: 'Mean IOP fell by 3.2 mmHg (p = 0.0004).', caution: 'Clinical significance needs judgement.' })
  };
  const ABS = 'Central corneal thickness was measured in patients with primary open angle glaucoma using ultrasound pachymetry in a tertiary eye hospital in south India over two years.';
  const fns = {
    'orie-ai': b => { window.__aiCalls.push(b); if (b.ai_opt_in !== true || b.task !== 'assist' || b.provider !== 'auto') return { __error: { status: 400, error: 'bad request' } };
      return { provider: 'gemini', model: 'gemini-flash-latest', kind: b.stage, result: R[b.stage](b.input), warnings: [], note: 'AI suggestion by Google Gemini (free tier).' }; },
    'orie-literature': b => ({ status: 'complete', groups: [
      { publication_ids: ['p1'], records: [{ provider: 'crossref', metadata: { title: b.query.kind === 'title' ? b.query.q : 'Global prevalence of glaucoma', authors: [{ family: 'Tham', given: 'Yih Chung' }], journal: 'Ophthalmology', year: '2014', volume: '121', issue: '11', pages: '2081-90', doi: '10.1016/j.ophtha.2014.05.013', abstract: ABS } }] }] })
  };
  const wrap = sb => { const orig = sb.createClient; sb.createClient = (...a) => { const c = orig(...a); const inv = c.functions.invoke;
    c.functions = { invoke: async (name, opts) => { const f = fns[name]; if (!f) return inv(name, opts); await new Promise(r => setTimeout(r, 20)); const r = f(opts.body);
      if (r.__error) return { data: null, error: Object.assign(new Error('x'), { context: { status: r.__error.status, json: async () => ({ error: r.__error.error }) } }) };
      return { data: r, error: null }; } }; return c; }; return sb; };
  let v; Object.defineProperty(window, 'supabase', { configurable: true, get() { return v; }, set(x) { v = wrap(x); } });
  let d; Object.defineProperty(window, '__fakeDb', { configurable: true, get() { return d; }, set(x) { d = x;
    x.thesis_requests = [{ id: 'r1', student_id: 's1', status: 'submitted', thesis_topic: 'Dry eye after cataract surgery', requirements: 'Prospective, 18 months', created_at: '2026-12-01' }];
    x.thesis_selection_cases = []; x.profiles = (x.profiles || []).concat([{ id: 's1', full_name: 'Student One' }]);
    (x.manual_thesis_references || []).forEach(r => { if (r.verification_status === 'verified') r.vancouver_text = r.vancouver_text || 'Ref'; });
    x.manual_thesis_chapters[0].content_html = '<p>Teh results was good in 40 eyes<sup data-manual-cite="11111111-1111-4111-8111-111111111111">1</sup>.</p><p>' + 'Central corneal thickness was measured in patients with primary open angle glaucoma using ultrasound pachymetry in a tertiary eye hospital in south India over two years.' + '</p><table><tbody><tr><td>keep</td></tr></tbody></table>';
  } });
})()"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce'); page = ctx.new_page(); errs = []; csp = []; dialogs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        serve(page); page.add_init_script(FAKE_FN)

        # ---- Help in Thesis Selection ----
        page.goto('https://ocued.test/#admin-selection'); page.wait_for_timeout(2200)
        box = page.locator('#selectionEditor [data-ai-help]')
        check(box.count() == 1, f'[{dev}] selection page has one AI help box')
        page.fill('#selectionForm [name=research_question]', 'My own question')
        box.get_by_role('button', name='Suggest a thesis plan').click(); page.wait_for_timeout(900)
        f = lambda n: page.input_value(f'#selectionForm [name={n}]')
        check(f('research_question') == 'My own question' and 'Dry eye after phacoemulsification' in f('proposed_titles') and f('pico_outcome') == 'OSDI, TBUT' and f('feas_ethics') == 'IEC needed',
              f'[{dev}] plan fills only the empty boxes (your text kept)', [f('research_question'), f('proposed_titles')])
        check('Tap Save as usual' in box.inner_text() or 'tap Save as usual' in box.inner_text(), f'[{dev}] nothing is saved automatically', box.inner_text()[-300:])
        call = page.evaluate('window.__aiCalls[0]')
        check(call['stage'] == 'selection_plan' and 'Student One' not in str(call) and call['input']['topic'] == 'Dry eye after cataract surgery', f'[{dev}] only topic and requirements are sent (no student name)')
        check(not any('free external AI' in d for d in dialogs) and 'Do not include patient details' in box.inner_text(), f'[{dev}] no confirmation pop-up; a short privacy note instead')

        # ---- Manual Thesis: chapter editor ----
        page.goto('about:blank'); page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(2200)
        if errs: print('errors so far:', errs[:3])
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '[data-manual-thesis-open]').click(); page.wait_for_timeout(800)
        vis(page, '#manualThesisOpenEditor').click(); page.wait_for_timeout(1000)
        ed = page.locator('#manualThesisChapterEditor [data-ai-help]')
        check(ed.count() == 1, f'[{dev}] chapter editor has one AI help box')
        body = '#manualThesisChapterBody'
        ed.get_by_role('button', name='Polish whole chapter').click(); page.wait_for_timeout(900)
        html = page.inner_html(body)
        check('The results were good in 40 eyes' in html and 'data-manual-cite="11111111-1111-4111-8111-111111111111"' in html and '<table>' in html, f'[{dev}] polish fixes language, keeps the citation and leaves the table', html[:300])
        pol = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'text_polish'][-1]
        check(pol['input']['paragraphs'][0] == 'Teh results was good in 40 eyes[1].', f'[{dev}] citations are sent as markers only', pol['input']['paragraphs'][0])
        ed.get_by_role('button', name='Undo last AI change').click(); page.wait_for_timeout(200)
        check('Teh results was good' in page.inner_html(body), f'[{dev}] undo restores the text before the AI change')
        ed.get_by_role('button', name='Draft this chapter').click(); page.wait_for_timeout(900)
        check('Suggested draft (not inserted yet)' in ed.inner_text() and page.evaluate('window.__pwned') is None, f'[{dev}] draft is previewed as text, not inserted')
        ed.get_by_role('button', name='Insert into the chapter').click(); page.wait_for_timeout(300)
        html = page.inner_html(body)
        check('<h3>Background</h3>' in html and 'irreversible blindness<sup data-manual-cite=' in html and '[data needed: number of eyes]' in html and '<img' not in html, f'[{dev}] draft inserted with real citation links; AI text stays text', html[-400:])
        ed.get_by_role('button', name='Undo last AI change').click(); page.wait_for_timeout(200)
        ed.get_by_role('button', name='Similarity check').click(); page.wait_for_timeout(1200)
        t = ed.inner_text()
        check('word overlap' in t and 'Rewrite in your own words' in t and 'not a full plagiarism' in t, f'[{dev}] similarity check flags the sentence copied from an abstract and says what it is', t[-500:])
        # selected-text polish
        page.evaluate("""() => { const b = document.getElementById('manualThesisChapterBody'); const p = b.querySelectorAll('p')[1]; const r = document.createRange(); r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 40); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); }""")
        page.wait_for_timeout(200)
        ed.get_by_role('button', name='Polish selected text').click(); page.wait_for_timeout(800)
        check('Selected text polished' in ed.inner_text(), f'[{dev}] selected text can be polished', ed.inner_text()[-300:])
        check(page.is_visible('#manualThesisSaveChapter'), f'[{dev}] the existing Save chapter button is still there')

        # ---- References: paste list ----
        rp = page.locator('#manualThesisRefPanel [data-ai-help]')
        check(rp.count() == 1 and page.locator('#manualThesisRefSearch').count() == 1 and page.locator('#manualThesisRefForm').count() == 1, f'[{dev}] reference list AI box added; existing search and manual form kept')
        if rp.count():
            rp.locator('textarea').fill('1. Tham YC, Li X. Global prevalence of glaucoma. Ophthalmology. 2014.\n2. Foster PJ. The definition of glaucoma. Br J Ophthalmol 2002.')
            rp.get_by_role('button', name='Read the list').click(); page.wait_for_timeout(800)
            check('2 references read' in rp.inner_text(), f'[{dev}] the pasted list is read into separate references', rp.inner_text()[-300:])
            before = page.evaluate('window.__fakeDb.manual_thesis_references.length')
            rp.get_by_role('button', name='Look up and add all').click(); page.wait_for_timeout(1500)
            refs = page.evaluate('window.__fakeDb.manual_thesis_references.slice(-2)')
            check(page.evaluate('window.__fakeDb.manual_thesis_references.length') == before + 2 and refs[0]['vancouver_text'].startswith('Tham YC. Global prevalence of glaucoma. Ophthalmology. 2014;121(11):2081-90.')
                  and all(r.get('verification_status') in (None, 'unverified') for r in refs), f'[{dev}] each is looked up and added in Vancouver style, unverified', refs)

        # ---- FOT: AI final review ----
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="fot"]').click(); page.wait_for_timeout(500)
        fr = page.locator('#manualThesisFotPanel [data-ai-help]')
        check(fr.count() == 1 and page.locator('#manualThesisDocxExport').count() == 1, f'[{dev}] FOT has the AI final review; Word export unchanged')
        fr.get_by_role('button', name='AI final review').click(); page.wait_for_timeout(900)
        check('HIGH · Results' in fr.inner_text() and 'Eye count differs' in fr.inner_text() and page.evaluate('window.__pwned') is None, f'[{dev}] review lists issues by chapter', fr.inner_text()[-300:])
        rev = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'thesis_review'][-1]
        check(all('<' not in ch['text'] for ch in rev['input']['chapters']), f'[{dev}] chapters are sent as plain text')

        # ---- Statistics ----
        page.goto('about:blank'); page.goto('https://ocued.test/#admin-tables-statistics'); page.wait_for_timeout(2000)
        st = page.locator('#admin-tables-statistics [data-ai-help]')
        check(st.count() == 1, f'[{dev}] statistics page has one AI help box')
        st.locator('input').first.fill('Is IOP lower after SLT?')
        st.get_by_role('button', name='Which test should I use?').click(); page.wait_for_timeout(800)
        check('Paired t-test' in st.inner_text() and 'Wilcoxon' in st.inner_text(), f'[{dev}] test suggestion shown')
        st.get_by_role('button', name='Write the interpretation').click(); page.wait_for_timeout(500)
        check('Run an analysis first' in st.inner_text(), f'[{dev}] interpretation needs a calculated result')
        page.evaluate("() => { const real = window.OcuStatsAi; window.OcuStatsAi = { variables: real.variables, current: () => ({ title: 'IOP before/after', test: 'Paired t-test', results: { n: 40, mean_diff: 3.2, p_value: 0.0004 } }) }; }")
        st.get_by_role('button', name='Write the interpretation').click(); page.wait_for_timeout(800)
        check(page.input_value('#statsInterpretation').startswith('Mean IOP fell by 3.2 mmHg'), f'[{dev}] interpretation written into the existing box')
        sent = [c for c in page.evaluate('window.__aiCalls') if c['stage'] == 'stats_explain'][-1]
        check(set(sent['input']['results'].keys()) == {'n', 'mean_diff', 'p_value'}, f'[{dev}] only summary results are sent')
        if dev == 'desktop': page.screenshot(path=str(OUT / 'stats.png'), full_page=False)

        check(not errs, f'[{dev}] no page errors', errs[:3])
        check(not csp, f'[{dev}] nothing blocked by the CSP', csp[:3])
        ctx.close()
    browser.close()
print(f'RESULT orie assist browser: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
