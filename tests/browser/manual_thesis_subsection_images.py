"""'+ Image' on every subheading and placeholder, in the chapter editor and FOT (simulated, fake Supabase).

Usage: python3 tests/browser/manual_thesis_subsection_images.py [OUT_DIR]
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ocued-subsection-images'); OUT.mkdir(parents=True, exist_ok=True)
FAKE = (ROOT / 'tests/browser/fake-supabase.js').read_text()
HTML = re.sub(r'(supabase-js@[^"]+"[^>]*?) integrity="[^"]+"', r'\1', (ROOT / 'index.html').read_text())
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'}
ROL = ('<h2>Definition of Papilledema</h2><p>Papilledema is optic disc swelling.</p><p>Second paragraph.</p>'
       '<h2>Anatomy of the Optic Nerve</h2><p>The optic nerve has four parts.</p>'
       '<h3>Subarachnoid Space</h3><p>CSF surrounds the nerve.</p>'
       '<h2>RNFL Anatomy</h2><p>The RNFL is thickest inferiorly.</p>'
       '<figure data-manual-placeholder="1"><p>[Figure placeholder]</p><figcaption>Figure 4 — RNFL Anatomy</figcaption></figure><p>After the figure.</p>')
SEED = """() => { const db = window.__fakeDb; const c = db.manual_thesis_chapters.find(x => x.id === 'c1');
  c.title = 'Review of Literature'; c.chapter_key = 'review-of-literature'; c.content_html = %s; }""" % repr(ROL).replace("'", '"') if False else None
results = []
def check(ok, name, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else ' — ' + str(detail)[:400]))

def serve(page):
    def handle(route):
        url = route.request.url
        if 'supabase-js' in url:
            seed = FAKE.replace("content_html: '<p>Glaucoma affects", "content_html: " + repr(ROL) + " || '<p>Glaucoma affects", 1)
            return route.fulfill(status=200, content_type='text/javascript', body=seed)
        if url.startswith('https://ocued.test/'):
            path = url.split('https://ocued.test/', 1)[1].split('?')[0].split('#')[0]
            if path in ('', 'index.html'): return route.fulfill(status=200, content_type='text/html', body=HTML)
            f = ROOT / path
            if f.is_file(): return route.fulfill(status=200, content_type=MIME.get(f.suffix, 'application/octet-stream'), body=f.read_bytes())
            return route.fulfill(status=404, body='')
        return route.abort()
    page.route('**/*', handle)

def vis(page, sel): return page.locator(sel + ' >> visible=true').first
def figs(page, sel):
    return page.eval_on_selector(sel, """b => [...b.children].map(e => e.tagName === 'FIGURE' ? ('FIG:' + (e.hasAttribute('data-manual-placeholder') ? 'placeholder' : (e.querySelector('img')?.dataset.manualAssetId ? 'img' : '?')) + ':' + (e.querySelector('figcaption')?.textContent || '')) : e.tagName + ':' + e.textContent.slice(0, 30))""")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce'); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); page.on('dialog', lambda d: d.accept())
        serve(page); page.goto('https://ocued.test/#admin-manual-thesis'); page.wait_for_timeout(2000)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="projects"]').click(); page.wait_for_timeout(300)
        vis(page, '#manualThesisProjectList [data-manual-thesis-open]').click(); page.wait_for_timeout(600)
        page.click('#manualThesisQuickEditor'); page.wait_for_timeout(1200)
        page.click('#tsChapterTabs [data-ts-chapter="c1"]'); page.wait_for_timeout(1000)  # chapter tabs (Thesis Studio)
        btns = page.locator('#manualThesisChapterEditor .subsection-image-layer > button:not([data-sub-here])')
        labels = btns.evaluate_all('els => els.map(e => e.textContent)')
        check(labels == ['+ Image', '+ Image', '+ Image', '+ Image', '+ Add image here'], f'[{dev}] editor: one button per subheading (4) and per placeholder (1)', labels)
        # Button sits on its heading line.
        pos = page.evaluate("""() => { const b = document.querySelectorAll('#manualThesisChapterEditor .subsection-image-layer > button:not([data-sub-here])')[1];
            const h = document.querySelectorAll('#manualThesisChapterBody > h2')[1]; const br = b.getBoundingClientRect(), hr = h.getBoundingClientRect();
            return [Math.round(br.top), Math.round(br.bottom), Math.round(hr.top), Math.round(hr.bottom)]; }""")
        check(pos[0] < pos[3] and pos[1] > pos[2], f'[{dev}] editor: button is beside its subheading', pos)
        # Cursor: tap inside a paragraph -> "+ Image here" appears beside it -> image goes right after that paragraph.
        para = page.locator('#manualThesisChapterBody > p', has_text='four parts')
        para.click(); page.wait_for_timeout(300)
        here = page.locator('#manualThesisChapterEditor [data-sub-here]')
        check(here.is_visible(), f'[{dev}] editor: "+ Image here" appears where the cursor is')
        hb = here.bounding_box(); pb = para.bounding_box()
        check(hb and pb and abs(hb['y'] - (pb['y'] + pb['height'])) < 80, f'[{dev}] editor: the button is next to the cursor line', (hb, pb))
        here.click(); page.wait_for_timeout(300)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisChapterBody')
        k = next(i for i, x in enumerate(order) if x.startswith('P:The optic nerve'))
        check(order[k + 1].startswith('FIG:img'), f'[{dev}] editor: image inserted right after the paragraph with the cursor', order)
        page.evaluate("() => { const b = document.getElementById('manualThesisChapterBody'); b.innerHTML = manualThesisSanitizeHtml(window.__fakeDb.manual_thesis_chapters.find(c => c.id === 'c1').content_html); manualThesisRehydrateImages(); }"); page.wait_for_timeout(300)
        # Cursor inside a placeholder caption -> replaces the placeholder.
        page.locator('#manualThesisChapterBody figure[data-manual-placeholder] figcaption').click(); page.wait_for_timeout(300)
        page.locator('#manualThesisChapterEditor [data-sub-here]').click(); page.wait_for_timeout(300)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisChapterBody')
        check(not any('placeholder' in x for x in order) and any(x.startswith('FIG:img') and 'RNFL Anatomy' in x for x in order), f'[{dev}] editor: cursor in a placeholder replaces it with the image', order)
        page.evaluate("() => { const b = document.getElementById('manualThesisChapterBody'); b.innerHTML = manualThesisSanitizeHtml(window.__fakeDb.manual_thesis_chapters.find(c => c.id === 'c1').content_html); manualThesisRehydrateImages(); b.scrollTop = 0; }"); page.wait_for_timeout(300)
        # Insert under "Anatomy of the Optic Nerve" (H2): goes after its H3 child subsection, before "RNFL Anatomy".
        btns.nth(1).click(); page.wait_for_timeout(300)
        check(page.is_visible('.subsection-image-picker'), f'[{dev}] editor: picker opens with the approved images')
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisChapterBody')
        i_fig = next((i for i, x in enumerate(order) if x.startswith('FIG:img')), -1)
        check(i_fig > 0 and order[i_fig - 1].startswith('P:CSF') and order[i_fig + 1].startswith('H2:RNFL'), f'[{dev}] editor: image lands at the end of that subsection (after its sub-subsection)', order)
        check('Figure 1 — Optic disc photograph · Source: Hospital OPD' in order[i_fig], f'[{dev}] editor: caption, numbering and source filled in', order[i_fig])
        # Insert under the H3: goes right after its paragraph, before the next H2.
        page.locator('#manualThesisChapterEditor .subsection-image-layer > button:not([data-sub-here])').nth(2).click(); page.wait_for_timeout(200)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisChapterBody')
        idx = [i for i, x in enumerate(order) if x.startswith('FIG:img')]
        check(len(idx) == 2 and order[idx[0] - 1].startswith('P:CSF'), f'[{dev}] editor: H3 image goes at the end of the H3 subsection', order)
        caps = [x.split(':', 2)[2] for x in order if x.startswith('FIG:')]
        check([c.split(' — ')[0] for c in caps] == ['Figure 1', 'Figure 2', 'Figure 3'], f'[{dev}] editor: figures renumbered in order', caps)
        # Placeholder: replaced, caption kept.
        page.locator('#manualThesisChapterEditor .subsection-image-layer > button:not([data-sub-here])', has_text='Add image here').click(); page.wait_for_timeout(200)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisChapterBody')
        check(not any('placeholder' in x for x in order) and any('RNFL Anatomy · Source' in x for x in order), f'[{dev}] editor: placeholder replaced, its caption kept', order)
        check('Unsaved' in page.inner_text('#manualThesisVersionLabel') or page.evaluate('() => manualThesisEditorState.dirty'), f'[{dev}] editor: chapter marked as changed')
        html = page.evaluate("() => manualThesisSanitizeHtml(document.getElementById('manualThesisChapterBody').innerHTML)")
        check('+ Image' not in html and 'subsection' not in html and 'src=' not in html, f'[{dev}] editor: buttons and private links are never part of the saved text')
        page.screenshot(path=str(OUT / f'editor-{dev}.png'))
        # Close picker without choosing.
        page.evaluate("() => { const b = document.getElementById('manualThesisChapterBody'); b.scrollTop = 0; b.scrollIntoView({block:'center'}); }"); page.wait_for_timeout(300)
        page.locator('#manualThesisChapterEditor .subsection-image-layer > button:not([data-sub-here])').first.click(); page.wait_for_timeout(200)
        page.click('.subsection-image-picker [data-sub-close]'); page.wait_for_timeout(200)
        check(page.locator('.subsection-image-picker').count() == 0, f'[{dev}] editor: picker can be closed without inserting')
        # Save, then FOT editing has the same buttons.
        page.click('#manualThesisSaveChapter'); page.wait_for_timeout(700)
        vis(page, '#admin-manual-thesis [data-manual-thesis-tab="fot"]').click(); page.wait_for_timeout(300)
        page.click('#manualThesisFotEditToggle'); page.wait_for_timeout(1500)
        fot = page.locator('#manualThesisFotSections section[data-chapter-id="c1"] .subsection-image-layer > button:not([data-sub-here])')
        check(fot.count() == 4, f'[{dev}] FOT: every subheading of the section has "+ Image"', fot.count())
        page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body]').scroll_into_view_if_needed(); page.wait_for_timeout(300)
        fot.nth(0).click(); page.wait_for_timeout(200)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body]')
        check(order[1].startswith('P:Papilledema') and order[2].startswith('P:Second') and order[3].startswith('FIG:img'), f'[{dev}] FOT: image lands at the end of the first subsection', order[:5])
        check('section(s)' in page.inner_text('#manualThesisFotEditStatus') or 'inserted' in page.inner_text('#manualThesisFotEditStatus'), f'[{dev}] FOT: section marked unsaved')
        # Phone keyboards replace the text node under the cursor while typing: the image must still go after that paragraph.
        fp2 = page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body] > p', has_text='Second paragraph')
        fp2.click(); page.wait_for_timeout(300)
        page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-sub-here]').click(); page.wait_for_timeout(300)
        page.evaluate("""() => { const p = [...document.querySelectorAll('#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body] > p')].find(x => x.textContent.startsWith('Second'));
            p.replaceChildren(document.createTextNode('Second paragraph, edited by the keyboard.')); }""")
        rows = page.locator('.subsection-image-picker [data-sub-asset]')
        check(rows.first.evaluate('e => e.tagName') == 'BUTTON', f'[{dev}] FOT: each image in the list is a real button')
        rows.first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body]')
        k = next(i for i, x in enumerate(order) if x.startswith('P:Second paragraph, edited'))
        check(order[k + 1].startswith('FIG:img'), f'[{dev}] FOT: image still goes after the paragraph when the keyboard rewrote its text', order)
        # FOT: cursor button too.
        fp = page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body] > p', has_text='CSF surrounds')
        fp.click(); page.wait_for_timeout(300)
        fhere = page.locator('#manualThesisFotSections section[data-chapter-id="c1"] [data-sub-here]')
        check(fhere.is_visible(), f'[{dev}] FOT: "+ Image here" appears at the cursor')
        fhere.click(); page.wait_for_timeout(300)
        page.locator('.subsection-image-picker [data-sub-asset]').first.click(); page.wait_for_timeout(400)
        order = figs(page, '#manualThesisFotSections section[data-chapter-id="c1"] [data-fot-body]')
        k = next(i for i, x in enumerate(order) if x.startswith('P:CSF'))
        check(order[k + 1].startswith('FIG:img'), f'[{dev}] FOT: image inserted right after the paragraph with the cursor', order)
        page.click('#manualThesisFotSave'); page.wait_for_timeout(800)
        saved = page.evaluate("() => window.__fakeDb.manual_thesis_chapters.find(c => c.id === 'c1').content_html")
        check(saved.count('<figure>') == 6 and 'Image' not in saved.replace('image', ''), f'[{dev}] FOT: saved with the new figure, without buttons', saved.count('<figure>'))
        page.screenshot(path=str(OUT / f'fot-{dev}.png'))
        check(not errs, f'[{dev}] no script errors', errs)
        ctx.close()
    browser.close()
print('RESULT manual_thesis_subsection_images: %d passed, %d failed' % (sum(results), len(results) - sum(results)))
sys.exit(0 if all(results) else 1)
