"""Daily quiz with 5 questions a day: numbering, one attempt each, running score (simulated, fake Supabase). Desktop and mobile.

Usage: python3 tests/browser/daily_quiz_five.py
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

SEED = """() => { window.__fakeDb.quiz_questions = [1,2,3,4,5].map(i => ({ id: 'q' + i, question: 'Question text ' + i, option_a: 'Alpha', option_b: 'Beta', option_c: 'Gamma', option_d: 'Delta', correct_option: 'B', explanation: 'Because ' + i, subspecialty: 'Retina', publish_date: '2026-12-19', published: true })); }"""
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        page.add_init_script('window.__fakeStudent = true')
        page.add_init_script('(() => { let v; Object.defineProperty(window, "__fakeDb", { configurable: true, get() { return v; }, set(x) { v = x; (' + SEED + ')(); } }); })()')
        page.goto('https://ocued.test/#quiz'); page.wait_for_timeout(1800)
        cards = page.locator('#quizLive [data-qcard]')
        check(cards.count() == 5, f'[{dev}] all 5 questions of the day are shown', cards.count())
        eb = page.locator('#quizLive [data-qcard] .eyebrow').all_inner_texts()
        check(eb and eb[0].upper() == 'QUESTION 1 OF 5' and 'QUESTION 5 OF 5' in eb[4].upper(), f'[{dev}] questions are numbered 1 of 5 to 5 of 5', eb)
        check(page.locator('#quizSummary').count() == 0 and 'Live until' not in page.inner_text('#quizLive') and 'Answered on' not in page.inner_text('#quizLive'), f'[{dev}] no extra information (no summary, live-until or subspecialty)')
        for i, opt in [(1, 'B'), (2, 'A')]:
            f = page.locator(f'form[data-qid="q{i}"]'); f.locator(f'input[value="{opt}"]').check(); f.locator('button[type=submit]').click(); page.wait_for_timeout(600)
        check(page.locator('[data-qcard="q1"].quiz-done').count() == 1 and page.locator('form[data-qid="q3"]').count() == 1, f'[{dev}] answered card locks, others stay open')
        check('Your answer is correct' in page.inner_text('[data-qcard="q1"]') and '✗ Your answer' in page.inner_text('[data-qcard="q2"]') and '✓ Correct answer' in page.inner_text('[data-qcard="q2"]'), f'[{dev}] right and wrong answers are marked')
        check(page.inner_text('[data-qcard="q2"] .eyebrow').upper() == 'QUESTION 2 OF 5', f'[{dev}] answered card still shows only its number')
        if dev == 'mobile': page.locator('[data-qcard="q2"]').scroll_into_view_if_needed(); page.screenshot(path='/tmp/quiz5.png')
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    browser.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
