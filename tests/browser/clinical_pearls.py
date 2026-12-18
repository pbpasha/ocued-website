"""Clinical Pearls: subspecialty tiles, type-of-pearl filters, topic index, search and one pearl opened in full (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/clinical_pearls.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png'}
SEED = """() => { window.__fakeDb.digest_posts = [
  { id: 'p1', title: 'OCT interpretation in CSCR', category: 'Clinical Pearls', subspecialty: 'Retina & Vitreous', pearl_type: 'Investigations', body: 'Smokestack leak on FFA; OCT shows subretinal fluid.', publish_date: '2026-12-01', published: true },
  { id: 'p2', title: 'OCT features of macular hole', category: 'Clinical Pearls', subspecialty: 'Retina & Vitreous', pearl_type: 'Investigations', body: 'x', publish_date: '2026-12-02', published: true },
  { id: 'p3', title: 'Managing wet AMD', category: 'Clinical Pearls', subspecialty: 'Retina & Vitreous', pearl_type: 'Management', body: 'x', publish_date: '2026-12-03', published: true },
  { id: 'p4', title: 'Gonioscopy grading', category: 'Clinical Pearls', subspecialty: 'Glaucoma', pearl_type: 'Examination', body: 'x', publish_date: '2026-12-04', published: true },
  { id: 'j1', title: 'Journal item', category: 'Journal Highlights', body: 'x', publish_date: '2026-12-05', published: true } ]; }"""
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
        page.goto('https://ocued.test/#dailyblog'); page.wait_for_timeout(1500); page.evaluate(SEED)
        titles = lambda: page.locator('#digestList h3, #digestList .pearl-index-item strong').all_inner_texts()
        page.locator('[data-digest-cat="Clinical Pearls"]').click(); page.wait_for_timeout(700)
        tiles = page.locator('.pearl-tile strong').all_inner_texts()
        check(tiles[:12] == ['Cornea & External Eye', 'Retina & Vitreous', 'Glaucoma', 'Neuro-ophthalmology', 'Paediatric Ophthalmology', 'Refractive Surgery',
              'Uvea', 'Oculoplasty', 'Squint & Strabismus', 'Lacrimal', 'Cataract & Anterior Segment', 'Ocular Oncology'] and titles() == [],
              f'[{dev}] Clinical Pearls opens the 12 subspecialties in order', tiles)
        check('3 pearls' in page.inner_text('.pearl-tile[data-pearl-sub="Retina & Vitreous"]') and 'Coming soon' in page.inner_text('.pearl-tile[data-pearl-sub="Uvea"]'),
              f'[{dev}] tiles show how many pearls each has')
        page.locator('.pearl-tile[data-pearl-sub="Retina & Vitreous"]').click(); page.wait_for_timeout(700)
        chips = page.locator('.pearl-chip').all_inner_texts()
        check(sorted(titles()) == ['Managing wet AMD', 'OCT features of macular hole', 'OCT interpretation in CSCR'] and chips[0] == 'All (3)' and 'Investigations (2)' in chips,
              f'[{dev}] a subspecialty shows its pearls and the type filters', [titles(), chips])
        heads = page.locator('.pearl-index-group h4').all_inner_texts()
        check(page.locator('.pearl-index-item').count() == 3 and page.locator('#digestList .pre').count() == 0 and heads and heads[0].startswith('Investigations') and heads[-1].startswith('Management'),
              f'[{dev}] the subspecialty opens as an index of topic titles grouped by type (no long list of full pearls)', heads)
        page.locator('.pearl-index-item', has_text='OCT interpretation in CSCR').click(); page.wait_for_timeout(400)
        check(page.locator('.pearl-detail h3').inner_text() == 'OCT interpretation in CSCR' and 'Smokestack' in page.inner_text('.pearl-detail') and page.locator('.pearl-index-item').count() == 0,
              f'[{dev}] tapping a topic opens that pearl in full')
        check(page.locator('[data-pearl-open]', has_text='Next').count() == 1, f'[{dev}] next/previous buttons move through the index')
        page.locator('[data-pearl-open]', has_text='Next').click(); page.wait_for_timeout(300)
        check(page.locator('.pearl-detail h3').inner_text() == 'Managing wet AMD', f'[{dev}] Next opens the following topic', page.locator('.pearl-detail h3').inner_text())
        page.locator('[data-pearl-index]').first.click(); page.wait_for_timeout(300)
        check(page.locator('.pearl-index-item').count() == 3, f'[{dev}] Back to index returns to the index')
        check(page.locator('#pearlSearch').is_visible() and 'Retina & Vitreous' in page.get_attribute('#pearlSearch', 'placeholder'), f'[{dev}] a search box appears inside the subspecialty')
        page.fill('#pearlSearch', 'macular'); page.wait_for_timeout(300)
        check(titles() == ['OCT features of macular hole'], f'[{dev}] search by title finds the topic', titles())
        page.fill('#pearlSearch', 'smokestack'); page.wait_for_timeout(300)
        check(titles() == ['OCT interpretation in CSCR'] and page.locator('.pearl-index-item mark').count() == 1, f'[{dev}] search also looks inside the pearl text and highlights the match', titles())
        page.locator('.pearl-index-item').first.click(); page.wait_for_timeout(300)
        check(page.locator('.pearl-detail h3').inner_text() == 'OCT interpretation in CSCR', f'[{dev}] a search result opens in full')
        page.locator('[data-pearl-index]').first.click(); page.wait_for_timeout(300)
        page.fill('#pearlSearch', 'zzzz'); page.wait_for_timeout(300)
        check(titles() == [] and 'No pearls' in page.inner_text('#digestStatus'), f'[{dev}] no match says so')
        if dev == 'mobile':
            page.fill('#pearlSearch', ''); page.wait_for_timeout(300); page.screenshot(path='/tmp/pearl_index.png')
        page.locator('.pearl-chip[data-pearl-type="Investigations"]').click(); page.wait_for_timeout(700)
        crumb = page.text_content('#digestHeading')
        check(sorted(titles()) == ['OCT features of macular hole', 'OCT interpretation in CSCR'] and crumb == 'Clinical Pearls → Retina & Vitreous → Investigations',
              f'[{dev}] Clinical Pearls → Retina & Vitreous → Investigations', [titles(), crumb])
        page.locator('.pearl-chip[data-pearl-type="Surgical tips"]').click(); page.wait_for_timeout(700)
        check(titles() == [] and page.is_visible('#digestEmpty'), f'[{dev}] an empty type says so')
        page.locator('[data-pearl-back]').click(); page.wait_for_timeout(700)
        check(page.locator('.pearl-tile').count() >= 12 and titles() == [], f'[{dev}] back returns to the subspecialties')
        page.locator('[data-digest-cat="Ophthalmology Updates"]').click(); page.wait_for_timeout(700)
        check(titles() == ['Journal item'] and page.locator('.pearl-tile').count() == 0, f'[{dev}] other categories are unchanged', titles())
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    # admin: a pearl needs a subspecialty
    ctx = browser.new_context(viewport={'width': 1366, 'height': 900}); page = ctx.new_page(); serve(page)
    page.goto('https://ocued.test/#admin-digest'); page.wait_for_timeout(1800)
    f = page.locator('form[data-cm="digest_posts"]')
    f.locator('[name=title]').fill('Test pearl'); f.locator('[name=body]').fill('Body')
    f.locator('[name=category]').select_option('Clinical Pearls'); f.locator('button[type=submit]').click(); page.wait_for_timeout(600)
    check('Choose a subspecialty' in page.text_content('[data-cm-status="digest_posts"]'), 'admin: a Clinical Pearl without a subspecialty is refused with a clear message')
    f.locator('[name=subspecialty]').select_option('Glaucoma'); f.locator('[name=pearl_type]').select_option('Exam & Viva')
    f.locator('button[type=submit]').click(); page.wait_for_timeout(800)
    saved = page.evaluate("() => window.__fakeDb.digest_posts.find(r => r.title === 'Test pearl')")
    check(saved and saved['subspecialty'] == 'Glaucoma' and saved['pearl_type'] == 'Exam & Viva', 'admin: subspecialty and type are saved', saved)
    ctx.close()
    browser.close()
print(f'RESULT clinical pearls: {sum(results)} passed, {len(results) - sum(results)} failed')
sys.exit(0 if all(results) else 1)
