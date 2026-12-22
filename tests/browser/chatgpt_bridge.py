"""Write with ChatGPT (copy instructions -> paste answer) in the Manual Thesis chapter editor (simulated, fake Supabase).

Usage: python3 tests/browser/chatgpt_bridge.py
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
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
ANSWER = """## Background
Glaucoma is a leading cause of irreversible blindness worldwide [1]. Central corneal thickness affects applanation readings [citation needed].

## Burden in India
**Glaucoma** remains under-diagnosed (Smith et al., 2019) [7]. See doi:10.9999/fake.123 for details.

- Patients with thin corneas
- Patients with high IOP

## For the reviewer
Check the Smith reference.
"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, permissions=['clipboard-read', 'clipboard-write']); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); page.on('dialog', lambda d: d.accept())
        serve(page); page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(2000)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '#manualThesisProjectList [data-manual-thesis-open]').click(); page.wait_for_timeout(600)
        page.click('#manualThesisQuickEditor'); page.wait_for_timeout(1200)
        page.click('#tsChapterTabs [data-ts-chapter="c1"]'); page.wait_for_timeout(1200)
        panel = page.locator('[data-chatgpt-bridge]')
        check(panel.count() == 1 and 'ChatGPT' in panel.inner_text(), f'[{dev}] chapter editor has the Write with ChatGPT panel')
        page.evaluate("document.getElementById('manualThesisChapterBody').innerHTML = '<p>Existing intro text. Contact dr.rao@example.com, UHID 2024/555.</p>'")
        panel.locator('textarea').first.fill('Cover CCT and IOP; about 800 words. Patient name: Ramesh Kumar')
        panel.locator('button', has_text='1. Copy instructions').click(); page.wait_for_timeout(1200)
        brief = page.evaluate('navigator.clipboard.readText()')
        check('Central corneal thickness in primary open angle glaucoma' in brief and 'CHAPTER: Introduction' in brief and 'Cross-sectional' in brief, f'[{dev}] copied brief has thesis title, chapter and design')
        check('[1] Tham YC' in brief and 'Sample unverified reference' not in brief, f'[{dev}] only verified references are listed, numbered', brief[brief.find('VERIFIED'):][:200])
        check('Never invent references' in brief and '[data needed' in brief and '## For the reviewer' in brief, f'[{dev}] brief carries the integrity rules and answer format')
        check('dr.rao@example.com' not in brief and '2024/555' not in brief and 'Ramesh' not in brief and '[email removed]' in brief, f'[{dev}] e-mails, hospital IDs and patient names are removed from the brief')
        open_link = panel.locator('a', has_text='Open ChatGPT')
        check(open_link.get_attribute('href') == 'https://chatgpt.com/' and open_link.get_attribute('target') == '_blank', f'[{dev}] Open ChatGPT opens chatgpt.com in a new tab')
        panel.locator('textarea[aria-label="ChatGPT\'s answer"]').fill(ANSWER)
        panel.locator('button', has_text='3. Insert').click(); page.wait_for_timeout(600)
        body_html = page.inner_html('#manualThesisChapterBody')
        check('Existing intro text' in body_html and body_html.index('Existing intro') < body_html.index('Background'), f'[{dev}] "Write the chapter" adds the draft after the existing text')
        check(page.locator('#manualThesisChapterBody h3', has_text='Background').count() == 1 and page.locator('#manualThesisChapterBody h3', has_text='For the reviewer').count() == 1, f'[{dev}] ## headings become chapter headings')
        sup = page.locator('#manualThesisChapterBody sup[data-manual-cite]')
        check(sup.count() == 1 and sup.first.get_attribute('data-manual-cite') == page.evaluate("window.__fakeDb.manual_thesis_references[0].id"), f'[{dev}] [1] becomes a citation of verified reference 1', sup.count())
        check('[7]' in page.inner_text('#manualThesisChapterBody') and '**' not in page.inner_text('#manualThesisChapterBody'), f'[{dev}] an unknown citation [7] stays as text; markdown bold removed')
        st = panel.locator('.status-msg').inner_text()
        check('7' in st and 'not in the verified list' in st and 'DOI/PMID' in st and 'author' in st and 'placeholder' in st, f'[{dev}] warnings: unknown citation, invented-looking DOI, author-year, placeholders', st)
        check(page.locator('#manualThesisChapterBody script').count() == 0, f'[{dev}] pasted text never becomes HTML')
        panel.locator('button', has_text='Undo insert').click(); page.wait_for_timeout(300)
        check('Background' not in page.inner_text('#manualThesisChapterBody') and 'Existing intro' in page.inner_text('#manualThesisChapterBody'), f'[{dev}] Undo insert restores the chapter')
        # improve: replaces text (no figures)
        panel.locator('select').first.select_option('improve')
        panel.locator('textarea[aria-label="ChatGPT\'s answer"]').fill('## Introduction\nA better written intro paragraph about glaucoma [1].')
        panel.locator('button', has_text='3. Insert').click(); page.wait_for_timeout(500)
        t = page.inner_text('#manualThesisChapterBody')
        check('better written intro' in t and 'Existing intro' not in t, f'[{dev}] "Improve" replaces the chapter text after confirmation', t[:200])
        page.evaluate("document.getElementById('manualThesisChapterBody').innerHTML = '<p>Old text</p><figure><img alt=x><figcaption>Figure 1</figcaption></figure>'")
        panel.locator('textarea[aria-label="ChatGPT\'s answer"]').fill('## Introduction\nNew version of the text that is long enough.')
        panel.locator('button', has_text='3. Insert').click(); page.wait_for_timeout(500)
        check(page.locator('#manualThesisChapterBody figure').count() == 1 and 'Old text' in page.inner_text('#manualThesisChapterBody'), f'[{dev}] figures and tables are never deleted (new text added at the end instead)')
        if dev == 'mobile': panel.scroll_into_view_if_needed(); page.screenshot(path='/tmp/chatgpt_bridge.png')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f"RESULT chatgpt bridge: {sum(results)} passed, {len(results) - sum(results)} failed"); sys.exit(0 if all(results) else 1)
