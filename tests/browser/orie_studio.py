"""ORIE AI Council and Presentation Studio in real Chrome, with the site's own CSP, a fake Supabase and FAKE AIs
(no network, no keys, no cost). Topic -> several AI drafts -> merge -> review -> edit -> chart from typed data ->
PowerPoint download (opened with python-pptx) -> preview -> video recording (checked with ffprobe) -> saved draft.

Usage: python3 tests/browser/orie_studio.py [output-dir]
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='ocued-studio-'))
OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())   # CSP kept
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'}
results = []
def check(ok, name, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:400]))

PDFJS_LOCAL = next((d for d in [Path('/opt/npm-tools/node_modules/pdfjs-dist'), ROOT / 'node_modules/pdfjs-dist'] if (d / 'legacy/build/pdf.min.mjs').is_file()), None)
def serve(page):
    def handle(route):
        url = route.request.url
        if 'supabase-js' in url: return route.fulfill(status=200, content_type='text/javascript', body=FAKE)
        m = re.match(r'https://cdn\.jsdelivr\.net/npm/pdfjs-dist@[^/]+/(legacy/build/[a-z.]+\.mjs)$', url)
        if m and PDFJS_LOCAL: return route.fulfill(status=200, content_type='text/javascript', headers={'Access-Control-Allow-Origin': '*'}, body=(PDFJS_LOCAL / m.group(1)).read_bytes())
        if url.startswith('https://ocued.test/'):
            path = url.split('https://ocued.test/', 1)[1].split('?')[0].split('#')[0]
            if path in ('', 'index.html'): return route.fulfill(status=200, content_type='text/html', body=HTML)
            f = ROOT / path
            if f.is_file(): return route.fulfill(status=200, content_type=MIME.get(f.suffix, 'application/octet-stream'), body=f.read_bytes())
            return route.fulfill(status=404, body='')
        return route.abort()
    page.route('**/*', handle)

# Fake orie-ai / orie-literature Edge Functions (wraps the fake client's functions.invoke).
FAKE_FN = r"""(() => {
  const EVIL = '<img src=x onerror="window.__pwned=1">';
  const deck = who => ({ title: 'Primary angle-closure glaucoma ' + EVIL, subtitle: 'For residents', slides: [
    { layout: 'title', title: 'Primary angle-closure glaucoma', bullets: [], notes: 'Welcome. Today we discuss angle closure.' },
    { layout: 'bullets', title: 'Who is at risk (' + who + ')', bullets: ['Hyperopic eyes with shallow anterior chambers [S1]', 'Older age and female sex [S1]', EVIL], notes: 'Risk factors from the population studies.', sources: ['S1'] },
    { layout: 'two_column', title: 'Laser vs lens extraction', left: ['Laser iridotomy'], right: ['Clear lens extraction [S2]'], notes: 'Compare the two approaches.', sources: ['S2'] },
    { layout: 'summary', title: 'Summary', bullets: ['Identify narrow angles by gonioscopy'], notes: 'Thank you.' } ] });
  window.__aiCalls = [];
  const fns = {
    'orie-ai': body => {
      window.__aiCalls.push(body);
      if (body.action === 'status') return { enabled: true, daily_limit: 40, used_today: { gemini: 3 }, usage_tracking: true, rules: 'Two free AIs only.', private_providers: ['workers_ai'],
        providers: [{ id: 'gemini', label: 'Google Gemini (free tier)', model: 'gemini-flash-lite-latest', configured: true, problem: null },
                    { id: 'workers_ai', label: 'Cloudflare Workers AI', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', configured: true, problem: null }] };
      if (body.ai_opt_in !== true) return { __error: { status: 400, error: 'opt in' } };
      if (body.action === 'speak') return { model: 'melotts', mime: 'audio/mpeg', audio_base64: '' };
      if (body.task === 'ideas' && body.input.member === 1) return { __error: { status: 429, error: 'Google Gemini (free tier): Free-tier limit reached for now.' } };
      if (body.task === 'ideas') return { provider: body.provider, ideas: [{ title: 'Idea from ' + body.provider + ' ' + EVIL, question: 'In children...', design: 'Cohort', why: 'Agreement', sources: ['S1'] }] };
      if (body.stage === 'draft' || body.stage === 'synthesize') return { provider: body.provider, deck: deck(body.stage === 'draft' ? body.provider : 'merged'), warnings: ['Slide 2: has statements marked [citation needed].'] };
      if (body.stage === 'review') return { provider: body.provider, review: { overall: 'Accurate overall ' + EVIL, issues: [{ slide: 2, severity: 'high', issue: 'Check the risk figure', suggestion: 'Cite the source' }] } };
    },
    'orie-literature': body => ({ status: 'complete', groups: [
      { publication_ids: ['pub1'], records: [{ provider: 'pubmed', metadata: { abstract: 'Population study of angle closure.' } }] },
      { publication_ids: ['pub2'], records: [{ provider: 'pubmed', metadata: {} }] }] })
  };
  const wrap = sb => { const orig = sb.createClient; sb.createClient = (...a) => { const c = orig(...a);
    const db = window.__fakeDb; db.orie_publications = [{ id: 'pub1', title: 'Prevalence of angle closure in South India', first_author: 'Vijaya L', journal: 'Ophthalmology', year: '2008', doi: '10.1016/j.ophtha.2007.01.001' },
      { id: 'pub2', title: 'Clear lens extraction versus laser peripheral iridotomy (EAGLE)', first_author: 'Azuara-Blanco A', journal: 'Lancet', year: '2016', pmid: '27707509' }];
    c.functions = { invoke: async (name, { body }) => { await new Promise(r => setTimeout(r, 30)); const r = fns[name] && fns[name](body);
      if (!r) return { data: null, error: Object.assign(new Error('not deployed'), { context: { status: 404, json: async () => ({}) } }) };
      if (r.__error) return { data: null, error: Object.assign(new Error('FunctionsHttpError'), { context: { status: r.__error.status, json: async () => ({ error: r.__error.error }) } }) };
      return { data: r, error: null }; } };
    return c; }; return sb; };
  let v; Object.defineProperty(window, 'supabase', { configurable: true, get() { return v; }, set(x) { v = wrap(x); } });
})()"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, accept_downloads=True)
        page = ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        serve(page); page.add_init_script(FAKE_FN)
        page.goto('https://ocued.test/#admin-orie'); page.wait_for_timeout(2000)
        tabs = page.eval_on_selector_all('#admin-orie .tabbar [data-orie-tab]', 'els => els.map(e => e.dataset.orieTab)')
        check('council' in tabs and 'studio' in tabs, f'[{dev}] ORIE tab bar has AI Council and Presentation Studio')
        if dev == 'desktop':
            nav = page.eval_on_selector_all('#moreToolsChildren a[data-page="admin-orie"]', 'els => els.map(e => e.textContent.trim())')
            check('AI Council' in nav and 'Presentations' in nav and nav[0] == 'Search papers' and len(nav) == len(set(nav)), '[desktop] More tools has AI Council and Presentations, no duplicates', nav)

        # --- AI Council: research ideas ---
        page.click('#admin-orie .tabbar [data-orie-tab="council"]'); page.wait_for_timeout(700)
        body = page.locator('#orieBody')
        check('Google Gemini (free tier)' in body.inner_text() and '3 / 40' in body.inner_text() and 'Groq' not in body.inner_text(), f'[{dev}] council status lists the free AIs and today\'s use')
        body.locator('input[name=topic]').fill('Myopia progression in Indian schoolchildren')
        check(body.locator('input[name=consent]').count() == 0 and 'Do not type student names' in body.inner_text(), f'[{dev}] no tick box; a short privacy note instead')
        body.get_by_role('button', name='Ask the AI Council for research ideas').click(); page.wait_for_timeout(1500)
        txt = body.inner_text()
        check('Idea from gemini' in txt, f'[{dev}] research ideas come back', txt[-600:])
        check('Gemini (second angle) — ideas: not available (Google Gemini (free tier): Free-tier limit' in txt, f'[{dev}] a failed angle is reported and the other continues', txt[-600:])
        runs = [c for c in page.evaluate('window.__aiCalls') if c.get('action') == 'run']
        check({c['provider'] for c in runs} == {'gemini'} and {c['input'].get('member') for c in runs if c['stage'] == 'draft'} == {0, 1}, f'[{dev}] public research ideas go only to Gemini, from two angles', [(c['provider'], c['stage']) for c in runs])

        # --- Presentation Studio: topic -> council -> deck ---
        page.click('#admin-orie .tabbar [data-orie-tab="studio"]'); page.wait_for_timeout(900)
        body.locator('input[name=topic]').fill('Primary angle-closure glaucoma')
        body.get_by_role('button', name='Create with the AI Council').click(); page.wait_for_timeout(2500)
        txt = body.inner_text()
        check('Draft ready' in page.inner_text('#admin-orie') or 'Slides (' in txt, f'[{dev}] the council produces a draft deck', txt[:500])
        check('How the AI Council worked on this draft' in txt, f'[{dev}] the council log is kept with the draft')
        check('Drafted by' in txt and 'merged by Gemini' in txt and 'checked by Gemini' in txt, f'[{dev}] contributors, merger and reviewer are shown', txt[:400])
        check('HIGH: Check the risk figure' in txt and 'Reviewer: Accurate overall' in txt, f'[{dev}] the reviewer\'s issues appear on the slide')
        check('[S1] ' in txt and 'Prevalence of angle closure in South India' in txt, f'[{dev}] real ORIE literature records are listed as sources')
        calls = [c for c in page.evaluate('window.__aiCalls') if c.get('task') == 'presentation']
        check({c['stage'] for c in calls} == {'draft', 'synthesize', 'review'} and all(c['ai_opt_in'] for c in calls), f'[{dev}] draft, merge and review steps ran with opt-in')
        check({c['provider'] for c in calls} == {'gemini'} and len([c for c in calls if c['stage'] == 'draft']) == 2, f'[{dev}] a topic-only (public) presentation goes only to Gemini: two drafts, merge, review')
        merge = next(c for c in calls if c['stage'] == 'synthesize')
        check(len(merge['input']['drafts']) == 2 and len(merge['input']['sources']) == 2, f'[{dev}] the merge receives every successful draft and the sources')
        check(page.evaluate('window.__pwned') is None and page.locator('#orieBody img').count() == 0, f'[{dev}] AI text is shown as text (no injected markup)')

        # edit a slide title and add a chart from typed data
        first = body.locator('article[data-slide="2"]')
        first.locator('input').first.fill('Who is at risk of angle closure')
        first.get_by_role('button', name='Chart from my data').click()
        first.locator('textarea[placeholder^="One row"]').fill('PACS, 12\nPAC, 7\nPACG, 4')
        first.locator('input[placeholder="Chart title"]').fill('Cases by stage')
        first.get_by_role('button', name='Make chart from this data').click(); page.wait_for_timeout(800)
        check('Chart: Cases by stage' in body.inner_text(), f'[{dev}] a chart is made from typed data only')
        bad = body.locator('article[data-slide="3"]')
        bad.get_by_role('button', name='Chart from my data').click()
        bad.locator('textarea[placeholder^="One row"]').fill('only one, 5')
        bad.get_by_role('button', name='Make chart from this data').click(); page.wait_for_timeout(300)
        check('at least two rows' in bad.inner_text(), f'[{dev}] a chart needs real rows of data')

        # PowerPoint download
        with page.expect_download() as dl:
            body.get_by_role('button', name='Download PowerPoint (.pptx)').click()
        f = OUT / f'studio-{dev}.pptx'; dl.value.save_as(str(f))
        info = json.loads(subprocess.run(['python3', '-I', '-c', '''import json,sys
from pptx import Presentation
p=Presentation(sys.argv[1]); print(json.dumps([{"title": s.shapes.title.text if s.shapes.title is not None else "", "pics": sum(1 for x in s.shapes if x.shape_type==13), "notes": s.notes_slide.notes_text_frame.text} for s in p.slides]))''', str(f)], capture_output=True, text=True, check=True).stdout)
        check(len(info) == 5 and info[1]['title'] == 'Who is at risk of angle closure' and info[1]['pics'] >= 2 and 'population studies' in info[1]['notes'], f'[{dev}] the downloaded PPTX opens with edits, chart, notes and a references slide', info)
        check(dl.value.suggested_filename.endswith('.pptx'), f'[{dev}] file name ends in .pptx', dl.value.suggested_filename)

        # preview
        body.get_by_role('button', name='Preview full screen').click(); page.wait_for_timeout(1200)
        painted = page.evaluate("() => { const c = document.querySelector('.orie-preview canvas'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4000) if (d[i] < 120) n++; return n; }")
        check(painted > 50, f'[{dev}] full-screen preview draws the slide', painted)
        if dev == 'desktop': page.screenshot(path=str(OUT / 'preview.png'))
        page.keyboard.press('ArrowRight'); page.wait_for_timeout(1500)
        if dev == 'desktop': page.screenshot(path=str(OUT / 'preview2.png'))
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        check(page.locator('.orie-preview').count() == 0, f'[{dev}] Esc closes the preview')

        # video (captions) — desktop only, it records in real time
        if dev == 'desktop':
            with page.expect_download(timeout=120000) as vdl:
                body.get_by_role('button', name='Record video').click()
            vf = OUT / ('studio.' + vdl.value.suggested_filename.split('.')[-1]); vdl.value.save_as(str(vf))
            page.wait_for_timeout(1500)
            probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', str(vf)], capture_output=True, text=True)
            pj = json.loads(probe.stdout or '{}'); streams = pj.get('streams', [])
            vs = [s for s in streams if s.get('codec_type') == 'video']
            check(vs and vs[0].get('width') == 1280 and vs[0].get('height') == 720, '[desktop] the recorded video is a playable 1280x720 file', probe.stdout[:300] + probe.stderr[:300])
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(vf), '-vf', 'select=eq(n\\,90)', '-frames:v', '1', str(OUT / 'video-frame.png')])
            check('Video downloaded' in body.inner_text(), '[desktop] video download reported to the admin', body.inner_text()[-300:])
            # narration uploaded by the presenter is mixed into the video
            wav = OUT / 'narration.wav'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', str(wav)], check=True)
            body.locator('article[data-slide="1"] input[type=file][accept="audio/*"]').set_input_files(str(wav)); page.wait_for_timeout(600)
            check('Narration: narration.wav' in body.inner_text(), '[desktop] narration audio attaches to a slide')
            body.locator('select[name=voice]').select_option('uploaded')
            with page.expect_download(timeout=120000) as adl:
                body.get_by_role('button', name='Record video').click()
            af = OUT / ('narrated.' + adl.value.suggested_filename.split('.')[-1]); adl.value.save_as(str(af))
            ap = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', str(af)], capture_output=True, text=True)
            check('"audio"' in ap.stdout, '[desktop] the narrated video has a sound track', ap.stdout[:300])

        # saved draft survives a reload
        page.reload(); page.wait_for_timeout(1800)
        page.click('#admin-orie .tabbar [data-orie-tab="studio"]'); page.wait_for_timeout(1000)
        check('Saved drafts (this browser)' in body.inner_text() and 'slides' in body.inner_text() and 'No drafts yet' not in body.inner_text(), f'[{dev}] the draft is kept in this browser after a reload')

        # PDF input: read in this browser with the pinned PDF.js, personal details removed by the server rules
        if dev == 'desktop' and PDFJS_LOCAL:
            from reportlab.lib.pagesizes import A4
            from reportlab.pdfgen import canvas as rl
            pdf = OUT / 'paper.pdf'; c = rl.Canvas(str(pdf), pagesize=A4)
            for pg in range(2):
                y = 800
                for k in range(40):
                    c.drawString(50, y, f'Page {pg + 1} line {k + 1}: anterior segment OCT measures angle opening distance in narrow angles.'); y -= 18
                c.showPage()
            c.save()
            page.locator('#orieBody').get_by_role('button', name='Close this presentation').click() if page.locator('#orieBody').get_by_role('button', name='Close this presentation').count() else None
            page.wait_for_timeout(400)
            body.locator('input[name=pdf]').set_input_files(str(pdf))
            body.locator('input[name=lit]').uncheck()
            n0 = len(page.evaluate('window.__aiCalls'))
            body.get_by_role('button', name='Create with the AI Council').click(); page.wait_for_timeout(5000)
            sent = [c for c in page.evaluate('window.__aiCalls')[n0:] if c.get('stage') == 'draft']
            txt0 = sent[0]['input'].get('source_text', '') if sent else ''
            check(sent and 'Page 2 line 40' in txt0 and sent[0]['input']['topic'] == 'paper', '[desktop] a PDF is read in the browser and its text goes to the council', (len(sent), txt0[:120], body.inner_text()[:300]))
            check('Slides (' in body.inner_text(), '[desktop] a deck is made from the PDF')
            pdf_runs = [c for c in page.evaluate('window.__aiCalls')[n0:] if c.get('action') == 'run']
            check(pdf_runs and all(c['provider'] == 'workers_ai' for c in pdf_runs), '[desktop] an attached PDF goes only to Cloudflare AI, never to Gemini', [c['provider'] for c in pdf_runs])
            body.get_by_role('button', name='Close this presentation').click(); page.wait_for_timeout(400)

        # blank presentation, no AI at all
        before = len(page.evaluate('window.__aiCalls'))
        body.locator('input[name=topic]').fill('Hand-made talk')
        body.get_by_role('button', name='Start a blank presentation (no AI)').click(); page.wait_for_timeout(600)
        check('Written by hand' in body.inner_text() and len(page.evaluate('window.__aiCalls')) == before, f'[{dev}] a blank presentation works without any AI call')

        for tab in tabs:
            page.click(f'#admin-orie .tabbar [data-orie-tab="{tab}"]'); page.wait_for_timeout(250)
        check(not errs, f'[{dev}] no page errors', errs[:3])
        check(not csp, f'[{dev}] nothing blocked by the site\'s Content Security Policy', csp[:3])
        ctx.close()
    browser.close()

print(f'RESULT orie studio browser: {sum(results)} passed, {len(results) - sum(results)} failed (files in {OUT})')
sys.exit(0 if all(results) else 1)
