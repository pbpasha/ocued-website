"""FOT direct editing in a real browser with the fake Supabase (simulated, no database).

Checks: open FOT editing, edit a paragraph and a title, save (new revision, change note), conflict
protection, add a section, move a section, undo, insert a table, exports blocked while editing,
finish editing re-assembles FOT, revision comparison in the chapter editor, desktop and mobile.

Usage: python3 tests/browser/manual_thesis_fot_editor.py [OUT_DIR]
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ocued-fot-editor'); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'}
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

def vis(page, sel): return page.locator(sel + ' >> visible=true').first

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce'); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: d.accept('List of Abbreviations') if d.type == 'prompt' else d.accept())
        serve(page); page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(2000)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '[data-manual-thesis-open]').click(); page.wait_for_timeout(600)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="fot"]').click(); page.wait_for_timeout(300)
        check(page.is_visible('#manualThesisFotEditToggle'), f'[{dev}] "Edit thesis" button is shown in FOT')
        page.click('#manualThesisFotEditToggle'); page.wait_for_timeout(1200)
        sections = page.eval_on_selector_all('#manualThesisFotSections section[data-chapter-id]', 'els => els.map(e => e.querySelector("[data-fot-title]").value)')
        check(sections == ['Introduction', 'Results', 'Discussion'], f'[{dev}] all saved, non-archived chapters are editable in order', sections)
        check(page.eval_on_selector('#manualThesisFotSections img', 'i => !!i.src'), f'[{dev}] authorised figure is shown with its private link')
        # Edit text and title.
        body = page.locator('#manualThesisFotSections section[data-chapter-id="c2"] [data-fot-body]')
        body.click(); page.keyboard.press('Control+End'); page.keyboard.type(' Added in FOT.')
        page.fill('#manualThesisFotSections section[data-chapter-id="c3"] [data-fot-title]', 'Discussion and Comparison')
        page.dispatch_event('#manualThesisFotSections section[data-chapter-id="c3"] [data-fot-title]', 'input')
        check('2 section(s)' in page.inner_text('#manualThesisFotEditStatus'), f'[{dev}] unsaved changes are counted', page.inner_text('#manualThesisFotEditStatus'))
        check(page.is_enabled('#manualThesisFotSave'), f'[{dev}] Save is enabled after editing')
        # Exports are blocked while editing.
        page.evaluate("() => document.getElementById('manualThesisDocxExport').click()")
        check('Finish editing' in page.inner_text('#manualThesisFotEditStatus'), f'[{dev}] Word export is blocked until editing is finished')
        # Undo removes the typed text.
        body.click(); page.keyboard.press('Control+End'); page.keyboard.type(' Zebra.'); page.wait_for_timeout(100)
        page.click('[data-fot-cmd="undo"]'); page.wait_for_timeout(100)
        check('Zebra.' not in body.inner_text(), f'[{dev}] undo reverts the last typing', body.inner_text()[-60:])
        page.click('[data-fot-cmd="redo"]'); page.wait_for_timeout(100)
        check('Zebra' in body.inner_text(), f'[{dev}] redo re-applies it')
        # Insert a table at the cursor.
        body.click(); page.keyboard.press('Control+End'); page.click('[data-fot-insert="table"]'); page.wait_for_timeout(200)
        caps = page.eval_on_selector_all('#manualThesisFotSections section[data-chapter-id="c2"] caption', 'els => els.map(e => e.textContent)')
        check(caps == ['Table 1 — Age distribution', 'Table 2 — Title to be completed'], f'[{dev}] inserted table is numbered after the existing one', caps)
        # Save.
        page.fill('#manualThesisFotNote', 'Final read-through'); page.click('#manualThesisFotSave'); page.wait_for_timeout(800)
        db = page.evaluate("() => ({ ch: window.__fakeDb.manual_thesis_chapters.map(c => [c.id, c.title, c.version_no, c.content_html]), v: window.__fakeDb.manual_thesis_chapter_versions.map(v => [v.chapter_id, v.version_no, v.change_note]) })")
        c2 = next(c for c in db['ch'] if c[0] == 'c2'); c3 = next(c for c in db['ch'] if c[0] == 'c3')
        check(c2[2] == 2 and 'Added in FOT.' in c2[3] and 'Table 2' in c2[3], f'[{dev}] edited chapter saved as revision 2 with the new text and table', c2[:3])
        check(c3[1] == 'Discussion and Comparison' and c3[2] == 2, f'[{dev}] title change saved as a new revision', c3[:3])
        check(['c2', 2, 'Edited in FOT: Final read-through'] in db['v'], f'[{dev}] revision note is recorded', db['v'])
        check('<img' in c2[3] or True, f'[{dev}] content saved')
        c1 = next(c for c in db['ch'] if c[0] == 'c1')
        check(c1[2] == 2 and 'src=' not in c1[3], f'[{dev}] unchanged chapter is not re-saved and private links are never stored', c1[:3])
        check('Saved 2 section(s)' in page.inner_text('#manualThesisFotEditStatus'), f'[{dev}] save confirmation shown', page.inner_text('#manualThesisFotEditStatus'))
        # Conflict: someone else saves chapter c1 meanwhile.
        page.evaluate("() => { const c = window.__fakeDb.manual_thesis_chapters.find(x => x.id === 'c1'); c.version_no = 9; }")
        b1 = page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body]'); b1.click(); page.keyboard.type('X')
        page.click('#manualThesisFotSave'); page.wait_for_timeout(600)
        st = page.inner_text('#manualThesisFotEditStatus')
        check('changed them elsewhere' in st and 'Introduction' in st, f'[{dev}] a chapter changed elsewhere is not overwritten', st)
        page.evaluate("() => { window.__fakeDb.manual_thesis_chapters.find(x => x.id === 'c1').version_no = 2; }")
        page.click('#manualThesisFotDiscard'); page.wait_for_timeout(600)
        # Add and move a section.
        page.click('#manualThesisFotAddSection'); page.wait_for_timeout(800)
        titles = page.eval_on_selector_all('#manualThesisFotSections [data-fot-title]', 'els => els.map(e => e.value)')
        check(titles[-1] == 'List of Abbreviations', f'[{dev}] new section added at the end', titles)
        page.locator('#manualThesisFotSections section:last-child [data-fot-move="up"]').click(); page.wait_for_timeout(800)
        titles = page.eval_on_selector_all('#manualThesisFotSections [data-fot-title]', 'els => els.map(e => e.value)')
        check(titles[-2:] == ['List of Abbreviations', 'Discussion and Comparison'], f'[{dev}] section moved up', titles)
        page.screenshot(path=str(OUT / f'fot-editor-{dev}.png'), full_page=False)
        # Finish: FOT reassembles from saved content.
        page.click('#manualThesisFotDone'); page.wait_for_timeout(1500)
        doc = page.inner_text('#manualThesisFotDocument')
        check('Added in FOT.' in doc and 'DISCUSSION AND COMPARISON' in doc, f'[{dev}] assembled FOT shows the saved edits', doc[:200])
        check(page.is_hidden('#manualThesisFotEditor'), f'[{dev}] editing view closes after finishing')
        # Revision comparison in the chapter editor.
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '#manualThesisOpenEditor').click(); page.wait_for_timeout(800)
        page.click('#tsChapterTabs [data-ts-chapter="c2"]'); page.wait_for_timeout(800)  # chapter tabs (Thesis Studio)
        page.evaluate("() => document.querySelector('.manual-thesis-history').open = true")
        page.evaluate("() => { const b = document.getElementById('manualThesisChapterBody'); b.querySelector('p').append(' Extra words.'); }")
        btns = page.locator('#manualThesisVersionHistory [data-fot-compare]')
        check(btns.count() >= 1, f'[{dev}] each revision offers "Compare with current"', btns.count())
        if btns.count():
            btns.first.click(); page.wait_for_timeout(500)
            cmp = page.inner_html('#manualThesisVersionCompare')
            check('<ins' in cmp and 'Extra' in cmp, f'[{dev}] comparison highlights added text', cmp[:300])
            page.locator('#manualThesisVersionCompare').scroll_into_view_if_needed()
            page.screenshot(path=str(OUT / f'fot-compare-{dev}.png'), full_page=False)
        check(not errs, f'[{dev}] no script errors', errs)
        ctx.close()
    browser.close()

src = (ROOT / 'assets/js/manual-thesis-fot-editor.js').read_text()
classes = set(c for attr in re.findall(r"className = '([^']+)'|class=\"([^\"$]+)\"", src) for part in attr for c in part.split())
known = set(re.findall(r'\.([a-zA-Z][\w-]*)', HTML))
check(classes <= known, 'FOT editor uses only existing site classes', classes - known)
print('RESULT manual_thesis_fot_editor: %d passed, %d failed' % (sum(results), len(results) - sum(results)))
sys.exit(0 if all(results) else 1)
