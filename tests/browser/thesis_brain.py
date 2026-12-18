"""Thesis Brain page in real Chrome with the site's CSP and a fake Supabase (no network, no keys, no cost):
starter instructions, add / edit / switch off / delete a knowledge note, source preferences saved, sidebar link.
Desktop and mobile.

Usage: python3 tests/browser/thesis_brain.py [output-dir]
"""
import re, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='ocued-brain-')); OUT.mkdir(parents=True, exist_ok=True)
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
db = lambda page, t: page.evaluate(f"window.__fakeDb.{t} || []")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce'); page = ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: d.accept())
        serve(page)
        page.goto('https://ocued.test/#admin'); page.wait_for_timeout(2000)
        check(page.locator('#thesisStudioChildren a[data-page="admin-thesis-brain"]').count() == 1, f'[{dev}] Thesis Brain is in the Thesis Studio menu')
        page.evaluate("""() => { window.__fakeDb.thesis_brain_items = [
          { id: 'std1', code: 'std.ins.integrity', standard: true, active: true, kind: 'instruction', scope: 'all', title: 'Integrity and patient privacy', tags: '', content: 'Never invent patients, numbers, results. ' + 'x'.repeat(300), created_at: '2026-01-01' },
          { id: 'std2', code: 'std.pro.methods', standard: true, active: true, kind: 'protocol', scope: 'writing', title: 'Protocol: Materials and Methods', tags: '', content: 'Sub-headings: Source of data; Study design.', created_at: '2026-01-01' }]; }""")
        page.evaluate("() => showPage('admin-thesis-brain')"); page.wait_for_timeout(800)
        lst = page.inner_text('#brainList')
        check(page.inner_text('#admin-thesis-brain h2') == 'Thesis Brain' and 'Integrity and patient privacy' in lst and 'Protocol: Materials and Methods' in lst and 'OcuEd standard (fixed)' in lst
              and page.locator('#brainList [data-brain-edit], #brainList [data-brain-del], #brainList [data-brain-toggle]').count() == 0 and not page.is_visible('#brainAdd'),
              f'[{dev}] opens on the OcuEd standard: listed, fixed (no edit, switch off or delete)', lst[:300])
        page.click('#brainList [data-brain-more]'); page.wait_for_timeout(100)
        check('x' * 300 in page.inner_text('#brainList'), f'[{dev}] Show all opens the full standard text')
        if dev == 'mobile': page.screenshot(path=str(OUT / 'brain-standard-mobile.png'), full_page=False)
        page.click('#admin-thesis-brain .tabbar [data-brain-tab="instruction"]'); page.wait_for_timeout(200)
        check('Nothing here yet' in page.inner_text('#brainList'), f'[{dev}] the team\'s own Instructions start empty (standard items are not mixed in)')
        # starter instructions
        page.click('#brainStarter'); page.wait_for_timeout(500)
        items = db(page, 'thesis_brain_items')
        items = [i for i in items if not i.get('standard')]
        check(len(items) >= 5 and all(i['kind'] == 'instruction' for i in items) and 'Language and tense' in page.inner_text('#brainList'), f'[{dev}] starter instructions added', len(items))
        page.click('#brainStarter'); page.wait_for_timeout(400)
        check(len([i for i in db(page, 'thesis_brain_items') if not i.get('standard')]) == len(items) and 'already here' in page.inner_text('#brainStatus'), f'[{dev}] starter instructions are not added twice')
        # knowledge note: add, with e-mail and phone removed
        page.click('#admin-thesis-brain .tabbar [data-brain-tab="knowledge"]'); page.wait_for_timeout(200)
        check(not page.is_visible('#brainStarter') and 'teaching notes' in page.inner_text('#brainHelp'), f'[{dev}] Knowledge tab explains itself')
        page.click('#brainAdd'); page.fill('#brainTitle', 'How we write Review of Literature')
        page.fill('#brainContent', 'Start with anatomy and physiology, then the disease, then earlier studies in date order, Indian studies first. Contact dr@x.com or 9845012345.')
        page.select_option('#brainScope', 'writing'); page.fill('#brainTags', 'review of literature')
        page.click('#brainSave'); page.wait_for_timeout(500)
        kn = [i for i in db(page, 'thesis_brain_items') if i['kind'] == 'knowledge']
        check(len(kn) == 1 and kn[0]['scope'] == 'writing' and '[email removed]' in kn[0]['content'] and '[phone removed]' in kn[0]['content'] and 'How we write Review' in page.inner_text('#brainList'),
              f'[{dev}] knowledge note saved, contact details removed', kn)
        if dev == 'mobile': page.screenshot(path=str(OUT / 'brain-knowledge-mobile.png'), full_page=False)
        # edit, switch off, delete
        page.click('#brainList [data-brain-edit]'); page.fill('#brainTitle', 'Review of Literature order'); page.click('#brainSave'); page.wait_for_timeout(500)
        check([i for i in db(page, 'thesis_brain_items') if i['kind'] == 'knowledge'][0]['title'] == 'Review of Literature order', f'[{dev}] note edited')
        page.click('#brainList [data-brain-toggle]'); page.wait_for_timeout(500)
        check([i for i in db(page, 'thesis_brain_items') if i['kind'] == 'knowledge'][0]['active'] is False and 'switched off' in page.inner_text('#brainList'), f'[{dev}] note switched off')
        page.fill('#brainSearch', 'zzz'); page.wait_for_timeout(100)
        check('Nothing matches' in page.inner_text('#brainList'), f'[{dev}] search filters the list'); page.fill('#brainSearch', '')
        # sources
        page.click('#admin-thesis-brain .tabbar [data-brain-tab="sources"]'); page.wait_for_timeout(200)
        check(page.is_visible('#brainSourcesForm') and not page.is_visible('#brainList'), f'[{dev}] Sources tab shows the preferences')
        page.uncheck('#brainSourcesForm [name=db_europepmc]'); page.fill('#brainFromYear', '2015'); page.check('#brainSourcesForm [name=indian_first]')
        page.fill('#brainJournals', 'Indian J Ophthalmol\nOphthalmology'); page.fill('#brainTopicSources', 'Recent PubMed reviews; problems we see in our OPD')
        page.click('#brainSaveSources'); page.wait_for_timeout(500)
        st = db(page, 'thesis_brain_settings')
        check(len(st) >= 1 and st[-1]['sources']['databases'] == ['pubmed'] and st[-1]['sources']['from_year'] == 2015 and st[-1]['sources']['indian_first'] is True
              and st[-1]['sources']['journals'] == ['Indian J Ophthalmol', 'Ophthalmology'], f'[{dev}] source preferences saved', st)
        if dev == 'mobile': page.screenshot(path=str(OUT / 'brain-sources-mobile.png'), full_page=False)
        page.click('#admin-thesis-brain .tabbar [data-brain-tab="knowledge"]'); page.wait_for_timeout(200)
        page.click('#brainList [data-brain-del]'); page.wait_for_timeout(500)
        check(not [i for i in db(page, 'thesis_brain_items') if i['kind'] == 'knowledge'], f'[{dev}] note deleted after confirming')
        check(not errs, f'[{dev}] no page errors', errs[:3])
        check(not csp, f'[{dev}] nothing blocked by the CSP', csp[:3])
        ctx.close()
    browser.close()
print(f'RESULT thesis brain browser: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
