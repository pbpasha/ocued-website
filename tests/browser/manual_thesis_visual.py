"""Visual check of Manual Thesis Production with a fake Supabase (simulated, no database).

1. Renders the admin dashboard and the student-facing welcome page from `main` and from this branch,
   desktop and mobile, and compares them pixel by pixel: unrelated pages must look identical.
2. Opens Manual Thesis Production as an admin, opens the sample project and editor, assembles FOT and
   saves screenshots of the references panel, editor tools and ORIE quality report.
3. Checks the new panels use only the existing classes and no new colours.

Usage: python3 tests/browser/manual_thesis_visual.py OUT_DIR [MAIN_INDEX_HTML]
"""
import re, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ocued-visual'); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
BRANCH = (ROOT / 'index.html').read_text()
MAIN = Path(sys.argv[2]).read_text() if len(sys.argv) > 2 else subprocess.run(['git', '-C', str(ROOT), 'show', 'origin/main:index.html'], capture_output=True, text=True, check=True).stdout
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'}
results = []
def check(ok, name, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:300]))

def serve(page, html, main_assets=False):
    def handle(route):
        url = route.request.url
        if 'supabase-js' in url: return route.fulfill(status=200, content_type='text/javascript', body=FAKE)
        if url.startswith('https://ocued.test/'):
            path = url.split('https://ocued.test/', 1)[1].split('?')[0].split('#')[0]
            # Test only: drop the Supabase SRI pin so the fake client can load (the real page keeps it).
            if path in ('', 'index.html'): return route.fulfill(status=200, content_type='text/html', body=re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', html))
            if main_assets and path.startswith('assets/js/'):
                r = subprocess.run(['git', '-C', str(ROOT), 'show', 'origin/main:' + path], capture_output=True)
                if r.returncode == 0: return route.fulfill(status=200, content_type='text/javascript', body=r.stdout)
                return route.fulfill(status=404, body='')
            f = ROOT / path
            if f.is_file(): return route.fulfill(status=200, content_type=MIME.get(f.suffix, 'application/octet-stream'), body=f.read_bytes())
            return route.fulfill(status=404, body='')
        return route.abort()
    page.route('**/*', handle)

def shot(browser, html, hash_, name, width, height, main_assets=False, before=None):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1, reduced_motion='reduce')
    page = ctx.new_page(); errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    serve(page, html, main_assets)
    page.goto('https://ocued.test/' + hash_); page.wait_for_timeout(2500)
    signed_in = page.evaluate("() => { const a = document.getElementById('appShell'); return !!a && getComputedStyle(a).display !== 'none' && !a.hidden; }")
    if not signed_in: errors.append('app shell not shown (not signed in)')
    if before: before(page)
    path = OUT / (name + '.png'); page.screenshot(path=str(path), full_page=False)
    ctx.close(); return path, errors

def same(a, b):
    from PIL import Image, ImageChops
    ia, ib = Image.open(a).convert('RGB'), Image.open(b).convert('RGB')
    if ia.size != ib.size: return False, 'size %s vs %s' % (ia.size, ib.size)
    # The admin sidebar links were renamed and regrouped on purpose (owner request, 18 Dec 2026): compare the page
    # without the sidebar's menu list (left 248 px below the logo on desktop). Its width, colours and logo are still compared.
    if ia.size[0] >= 1000:
        from PIL import ImageDraw
        for im in (ia, ib): ImageDraw.Draw(im).rectangle([0, 110, 247, im.size[1]], fill=(0, 0, 0))
    box = ImageChops.difference(ia, ib).getbbox()
    return box is None, box

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # 1. Unrelated pages unchanged.
    for hash_, label in [('#admin', 'admin-dashboard'), ('#home', 'home')]:
        for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
            a, ea = shot(browser, MAIN, hash_, f'main-{label}-{dev}', w, h, main_assets=True)
            # Owner request (18 Dec 2026): the Command Centre "Production" tab and the "Thesis Production" quick action now
            # say "Thesis Studio". Put the old words back on the branch copy so everything else is compared pixel for pixel.
            relabel = lambda pg: pg.evaluate("""() => { const t = document.querySelector('#admin .tabbar a[data-page="admin-manual-thesis"]'); if (t) t.textContent = 'Production';
              document.querySelectorAll('.qa-list a[data-page="admin-manual-thesis"]').forEach(a => { a.lastChild.textContent = 'Thesis Production'; }); }""")
            b, eb = shot(browser, BRANCH, hash_, f'branch-{label}-{dev}', w, h, before=relabel)
            ok, box = same(a, b)
            check(ok, f'{label} ({dev}) looks identical to main', box)
            check(not eb, f'{label} ({dev}) has no script errors on this branch', eb)
    # 2. Manual Thesis Production screens.
    def click(page, sel): page.locator(sel + ' >> visible=true').first.click()
    def open_project(page):
        click(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]'); page.wait_for_timeout(300)
        click(page, '[data-manual-thesis-open]'); page.wait_for_timeout(600)
    def open_editor(page):
        open_project(page); click(page, '#manualThesisOpenEditor'); page.wait_for_timeout(800)
        page.locator('#manualThesisChapterEditor').scroll_into_view_if_needed()
    def fot(page):
        open_project(page)
        click(page, '#admin-manual-thesis [data-manual-thesis-tab="fot"]'); page.wait_for_timeout(300)
        click(page, '#manualThesisAssembleFot'); page.wait_for_timeout(1500)
        page.locator('#manualThesisQcPanel').scroll_into_view_if_needed()
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        _, e1 = shot(browser, BRANCH, '#admin-manual-thesis', f'manual-references-{dev}', w, h, before=lambda pg: (open_project(pg), pg.locator('#manualThesisRefPanel').scroll_into_view_if_needed()))
        _, e2 = shot(browser, BRANCH, '#admin-manual-thesis', f'manual-editor-{dev}', w, h, before=open_editor)
        _, e3 = shot(browser, BRANCH, '#admin-manual-thesis', f'manual-fot-quality-{dev}', w, h, before=fot)
        check(not (e1 or e2 or e3), f'Manual Thesis screens ({dev}) have no script errors', e1 + e2 + e3)
    # 3. Behaviour on the page.
    ctx = browser.new_context(viewport={'width': 1366, 'height': 900}, reduced_motion='reduce'); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e))); serve(page, BRANCH)
    page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(1200); fot(page)
    doc = page.inner_text('#manualThesisFotDocument')
    check('OLD NOTES' not in doc, 'archived chapter is left out of FOT')
    check('BIBLIOGRAPHY' in doc and 'Tham YC' in doc, 'bibliography is generated in citation order')
    sups = page.eval_on_selector_all('#manualThesisFotDocument sup', 'els => els.map(e => e.textContent)')
    check(sups == ['1', '2'], 'citations numbered 1, 2 in order of first citation', sups)
    report = page.text_content('#manualThesisQcReport')  # includes collapsed sections
    check('must be fixed before approval' in report, 'quality report is shown')
    check(page.is_disabled('#manualThesisQcApprove'), 'approval is disabled while must-fix issues remain')
    for needle in ['Placeholder not yet replaced', 'Sample unverified reference', 'Table 2', 'p < 0.001', 'Not available']:
        check(needle in report, f'quality report mentions "{needle}"')
    click(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]'); click(page, '#manualThesisOpenEditor'); page.wait_for_timeout(800)
    options = page.eval_on_selector_all('#manualThesisChapterSelect option', 'els => els.map(e => e.textContent)')
    check(not any('Old notes' in o for o in options), 'archived chapter is not in the chapter list', options)
    check('Old notes' in page.text_content('#manualThesisArchivedChapters'), 'archived chapter can be restored from "Archived chapters"')
    cites = page.eval_on_selector_all('#manualThesisCiteSelect option', 'els => els.length')
    check(cites == 3, 'citation list offers the project references', cites)
    stats = page.eval_on_selector_all('#manualThesisStatsSelect option', 'els => els.map(e => e.textContent)')
    check(stats == ['Choose an approved table or result…', 'Table: Age distribution of eyes', 'Result: IOP before and after treatment'], 'approved statistics are offered in the editor', stats)
    page.click('#manualThesisChapterBody'); page.keyboard.press('End')
    page.select_option('#manualThesisStatsSelect', '0'); click(page, '#manualThesisInsertStats'); page.wait_for_timeout(300)
    body = page.inner_html('#manualThesisChapterBody')
    check('Age distribution of eyes' in body and '<td>28</td>' in body, 'approved table is inserted into the chapter exactly', body[-300:])
    check(not errs, 'no script errors during the workflow', errs)
    ctx.close(); browser.close()

# 4. New UI uses existing styles only.
src = (ROOT / 'assets/js/manual-thesis-quality.js').read_text()
classes = set(c for attr in re.findall(r'class="([^"$]+)"', src) for c in attr.split())
known = set(re.findall(r'\.([a-zA-Z][\w-]*)', BRANCH))
# manual-thesis-bibliography is a lookup hook with no styling of its own.
check(classes - {'manual-thesis-bibliography'} <= known, 'every class used by the new panels already exists in the site CSS', classes - known - {'manual-thesis-bibliography'})
check(not re.search(r'#[0-9a-fA-F]{3,6}\b|rgb\(|font-family|font-size|color:|background', re.sub(r'https?://\S+', '', src)), 'new panels add no colours or fonts')
print('RESULT manual_thesis_visual: %d passed, %d failed' % (sum(results), len(results) - sum(results)))
sys.exit(0 if all(results) else 1)
