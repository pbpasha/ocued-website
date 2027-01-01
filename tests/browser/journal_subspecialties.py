"""Journal Updates grouped by subspecialty: tiles with counts, one subspecialty's articles, All articles, General / Other
and search (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/journal_subspecialties.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
SEED = """() => { window.__fakeDb.digest_posts = [
  { id: 'j1', title: 'Crosslinking for keratoconus', category: 'Journal Highlights', subspecialty: 'Cornea & External Eye', body: 'Cornea · 01 Dec 2026\\nPMID: 1', source: 'https://pubmed.ncbi.nlm.nih.gov/1/', publish_date: '2026-12-01', published: true },
  { id: 'j2', title: 'Fungal keratitis treatments', category: 'Journal Highlights', subspecialty: 'Cornea & External Eye', body: 'Cochrane · natamycin\\nPMID: 2', source: 'https://pubmed.ncbi.nlm.nih.gov/2/', publish_date: '2026-12-05', published: true },
  { id: 'j3', title: 'SLT versus latanoprost', category: 'Journal Highlights', subspecialty: 'Glaucoma', body: 'Journal of glaucoma\\nPMID: 3', source: 'https://pubmed.ncbi.nlm.nih.gov/3/', publish_date: '2026-12-03', published: true },
  { id: 'j4', title: 'Organ-on-a-chip for the eye', category: 'Journal Highlights', subspecialty: null, body: 'IJO\\nPMID: 4', source: 'https://pubmed.ncbi.nlm.nih.gov/4/', publish_date: '2026-12-02', published: true },
  { id: 'j5', title: 'Unpublished draft', category: 'Journal Highlights', subspecialty: 'Glaucoma', body: 'x', publish_date: '2026-12-02', published: false },
  { id: 'p1', title: 'A pearl', category: 'Clinical Pearls', subspecialty: 'Glaucoma', pearl_type: 'Examination', body: 'x', publish_date: '2026-12-01', published: true } ]; }"""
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

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true')
        page.goto('https://ocued.test/#home'); page.wait_for_timeout(1500); page.evaluate(SEED)
        page.evaluate("showPage('journals')"); page.wait_for_timeout(1200)
        titles = lambda: page.locator('#journalList h3').all_inner_texts()
        tiles = page.locator('#journalNav .pearl-tile strong').all_inner_texts()
        check(tiles[:12] == ['Cornea & External Eye', 'Retina & Vitreous', 'Glaucoma', 'Neuro-ophthalmology', 'Paediatric Ophthalmology', 'Refractive Surgery',
              'Uvea', 'Oculoplasty', 'Squint & Strabismus', 'Lacrimal', 'Cataract & Anterior Segment', 'Ocular Oncology'] and tiles[12:] == ['General / Other', 'All articles'] and titles() == [],
              f'[{dev}] Journal Updates opens with the subspecialty tiles, not a long list', tiles)
        check('2 articles' in page.inner_text('[data-journal-sub="Cornea & External Eye"]') and '1 article' in page.inner_text('[data-journal-sub="Glaucoma"]')
              and 'Coming soon' in page.inner_text('[data-journal-sub="Uvea"]') and '4 articles' in page.inner_text('[data-journal-sub="*"]'),
              f'[{dev}] tiles count published journal articles only (no pearls, no drafts)')
        page.locator('[data-journal-sub="Cornea & External Eye"]').click(); page.wait_for_timeout(400)
        check(titles() == ['Fungal keratitis treatments', 'Crosslinking for keratoconus'], f'[{dev}] a subspecialty shows its articles, newest first', titles())
        check(page.locator('#journalList a[href="https://pubmed.ncbi.nlm.nih.gov/2/"]').count() == 1, f'[{dev}] the article keeps its PubMed link')
        page.fill('#journalSearch', 'natamycin'); page.wait_for_timeout(300)
        check(titles() == ['Fungal keratitis treatments'] and 'found' in page.inner_text('#journalCount'), f'[{dev}] search looks inside the article text', titles())
        check(page.evaluate('document.activeElement && document.activeElement.id') == 'journalSearch', f'[{dev}] typing keeps the search box focused')
        page.fill('#journalSearch', 'zzzz'); page.wait_for_timeout(300)
        check(titles() == [] and 'No articles match' in page.inner_text('#journalList'), f'[{dev}] no match says so')
        page.locator('button[data-journal-back]').click(); page.wait_for_timeout(300)
        check(page.locator('#journalNav .pearl-tile').count() == 14 and titles() == [], f'[{dev}] back returns to the tiles')
        page.locator('[data-journal-sub="__general"]').click(); page.wait_for_timeout(300)
        check(titles() == ['Organ-on-a-chip for the eye'], f'[{dev}] General / Other holds unsorted articles', titles())
        page.locator('button[data-journal-back]').click(); page.wait_for_timeout(300)
        page.locator('[data-journal-sub="*"]').click(); page.wait_for_timeout(300)
        check(titles() == ['Fungal keratitis treatments', 'SLT versus latanoprost', 'Organ-on-a-chip for the eye', 'Crosslinking for keratoconus'],
              f'[{dev}] All articles lists everything newest first', titles())
        if dev == 'mobile':
            page.locator('button[data-journal-back]').click(); page.wait_for_timeout(300); page.screenshot(path='/tmp/journal_tiles.png')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f'{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
