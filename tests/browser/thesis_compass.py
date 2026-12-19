"""Thesis Compass by OcuEd: subspecialties, topics with PubMed references, search, request support (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/thesis_compass.py
"""
import re, sys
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

SEED = """() => { const ref = (p, t) => ({ pmid: p, title: t, journal: 'IOVS', pub_year: 2014, authors: 'Wang JK, et al.', doi: null, url: 'https://pubmed.ncbi.nlm.nih.gov/' + p + '/', position: 1 });
  window.__fakeDb.thesis_compass_topics = [
    { id: 't1', subspecialty: 'Neuro-ophthalmology', title: 'Peripapillary RNFL thickness on OCT in papilledema and its correlation with Frisen grade', study_design: 'Cross-sectional observational study', rationale: 'Uses OCT.', status: 'published', sort_order: 10, thesis_compass_refs: [ref('20660833', 'OCT of the optic nerve head in papilledema'), { ...ref('24647009', 'Retinal layer changes in papilledema'), position: 2 }] },
    { id: 't2', subspecialty: 'Neuro-ophthalmology', title: 'Optic neuritis: clinical profile and visual recovery', study_design: 'Prospective observational study', rationale: 'Common.', status: 'published', sort_order: 20, thesis_compass_refs: [ref('1', 'Optic neuritis treatment trial'), ref('2', 'Visual recovery after optic neuritis')] },
    { id: 't3', subspecialty: 'Glaucoma', title: 'Agreement between non-contact and Goldmann tonometry', study_design: 'Cross-sectional observational study', rationale: 'Cheap.', status: 'published', sort_order: 30, thesis_compass_refs: [ref('3', 'NCT vs GAT'), ref('4', 'CCT and tonometry')] },
    { id: 't4', subspecialty: 'Glaucoma', title: 'A draft topic students must not see', status: 'draft', sort_order: 40, thesis_compass_refs: [] } ]; }"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true')
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#home'); page.wait_for_timeout(1500)
        check(page.locator('#studentNav [data-page="compass"]').count() == 1 and 'Thesis Compass' in page.inner_text('#studentNav'), f'[{dev}] Thesis Compass tab is in the student menu')
        if dev == 'mobile': page.screenshot(full_page=True, path='/tmp/compass_home.png')
        check(page.locator('#home .tiles [data-page="compass"]').count() == 0 and page.locator('#home .compass-feature').is_visible(), f'[{dev}] Home shows Thesis Compass as its own large card, not a small tile')
        page.locator('.compass-feature').click(); page.wait_for_timeout(1000)
        tiles = page.locator('#compassBody .pearl-tile strong').all_inner_texts()
        check(len(tiles) == 12 and '2 topics' in page.inner_text('[data-compass-sub="Neuro-ophthalmology"]') and 'Coming soon' in page.inner_text('[data-compass-sub="Uvea"]'),
              f'[{dev}] 12 subspecialties with topic counts (published only)', [tiles, page.inner_text('[data-compass-sub="Glaucoma"]')])
        check('1 topic' in page.inner_text('[data-compass-sub="Glaucoma"]'), f'[{dev}] draft topics are not counted or shown')
        page.locator('[data-compass-sub="Neuro-ophthalmology"]').click(); page.wait_for_timeout(500)
        cards = page.locator('.compass-topic h3').all_inner_texts()
        check(len(cards) == 2 and 'Neuro-ophthalmology' in page.text_content('#compassCrumb'), f'[{dev}] a subspecialty lists its topics', cards)
        links = page.evaluate("() => [...document.querySelectorAll('.compass-topic a[target=_blank]')].map(a => a.href)")
        check(len(links) == 4 and all(l.startswith('https://pubmed.ncbi.nlm.nih.gov/') for l in links), f'[{dev}] each topic shows its PubMed references as links', links)
        # Back: a visible button (top and bottom of a long list) and the phone's Back button
        check(page.locator('#compassCrumb button[data-compass-sub=""]').is_visible() and 'All subspecialties' in page.inner_text('#compassCrumb button'), f'[{dev}] a clear "← All subspecialties" button above the topics')
        page.locator('#compassCrumb button[data-compass-sub=""]').click(); page.wait_for_timeout(500)
        check(page.locator('#compassBody .pearl-tile').count() == 12 and page.evaluate("() => location.hash") == '#compass', f'[{dev}] the back button returns to the subspecialty list')
        page.locator('[data-compass-sub="Neuro-ophthalmology"]').click(); page.wait_for_timeout(500)
        page.go_back(); page.wait_for_timeout(600)
        check(page.locator('#compassBody .pearl-tile').count() == 12 and page.locator('#compass').is_visible(), f'[{dev}] the phone Back button returns to the subspecialty list, not out of the page')
        page.locator('[data-compass-sub="Neuro-ophthalmology"]').click(); page.wait_for_timeout(500)
        page.fill('#compassSearch', 'papill'); page.wait_for_timeout(300)
        check(page.locator('.compass-topic').count() == 1 and 'papilledema' in page.inner_text('.compass-topic h3'), f'[{dev}] search finds the papilledema topic')
        page.locator('[data-compass-sub=""]').first.click(); page.wait_for_timeout(300)
        page.fill('#compassSearch', 'tonometry'); page.wait_for_timeout(300)
        check(page.locator('.compass-topic').count() == 1 and 'Goldmann' in page.inner_text('.compass-topic h3'), f'[{dev}] search across all subspecialties')
        page.locator('[data-compass-topic="t3"]').click(); page.wait_for_timeout(900)
        check(page.evaluate("() => location.hash") == '#submit' and 'Goldmann' in page.input_value('#requestForm [name=topic]') and 'Thesis Compass' in page.input_value('#requestForm [name=message]'),
              f'[{dev}] Request support opens Submit Thesis with the topic filled in', [page.evaluate("() => location.hash"), page.input_value('#requestForm [name=topic]')])
        if dev == 'mobile':
            page.evaluate("showPage('compass')"); page.wait_for_timeout(1200); page.fill('#compassSearch', ''); page.wait_for_timeout(300); page.screenshot(full_page=False, path='/tmp/compass_tiles.png')
            page.locator('[data-compass-sub="Neuro-ophthalmology"]').click(); page.wait_for_timeout(500); page.screenshot(full_page=False, path='/tmp/compass_list.png')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'RESULT thesis compass: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
