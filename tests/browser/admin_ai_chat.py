"""Admin Ask AI page: question/answer flow, formatting, errors, copy, new chat; students cannot see it (simulated /api/ask). Desktop and mobile."""
import json, re, sys, zipfile, io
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

import json as _json
ANSWER = "## Sample size for two proportions\n\nUse **n = (Za + Zb)^2 x [p1(1-p1) + p2(1-p2)] / (p1 - p2)^2**.\n\n- Za = 1.96 for 5% significance\n- Zb = 0.84 for 80% power\n\n1. Choose p1 and p2\n2. Add 10% for dropouts\n\n<script>alert(1)</script>"
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for w, h, dev in [(1366, 900, 'desktop'), (390, 844, 'mobile')]:
        ctx = browser.new_context(viewport={'width': w, 'height': h}); page = ctx.new_page(); errs = []; seen = []
        page.on('pageerror', lambda e: errs.append(str(e))); serve(page)
        state = {'mode': 'ok'}
        def api(route):
            body = _json.loads(route.request.post_data or '{}'); seen.append({'body': body, 'auth': route.request.headers.get('authorization', '')})
            if state['mode'] == 'limit':
                return route.fulfill(status=429, content_type='application/json', body=_json.dumps({'error': "Today's AI question limit (60) has been reached. It resets at 5:30 am India time."}))
            route.fulfill(status=200, content_type='application/json', body=_json.dumps({'answer': ANSWER if len(body['messages']) == 1 else 'Follow-up answer', 'source': 'Gemini', 'remaining': 59 - len(seen)}))
        page.route('**/api/ask', api)
        page.goto('https://ocued.test/#admin'); page.wait_for_timeout(2500)
        link = page.locator('a[data-page="admin-ai"]')
        check(link.count() >= 1 and 'Ask AI' in link.first.inner_text(), f'[{dev}] admin menu has Ask AI')
        page.evaluate("document.querySelector('a[data-page=\"admin-ai\"]').click()"); page.wait_for_timeout(600)
        check(page.is_visible('#aiForm') and 'AI can be wrong' in page.inner_text('#admin-ai'), f'[{dev}] Ask AI page opens with the accuracy and privacy note')
        page.fill('#aiInput', 'How do I calculate sample size for two proportions?'); page.click('#aiSend'); page.wait_for_timeout(1200)
        check(len(seen) == 1 and seen[0]['body']['messages'] == [{'role': 'user', 'content': 'How do I calculate sample size for two proportions?'}] and seen[0]['auth'].startswith('Bearer '), f'[{dev}] question is sent with the admin sign-in token', seen[:1])
        bot = page.locator('.ai-bot').last
        check(bot.locator('h4').inner_text().startswith('Sample size') and bot.locator('strong').count() >= 1 and bot.locator('ul li').count() == 2 and bot.locator('ol li').count() == 2, f'[{dev}] answer is shown formatted (heading, bold, bullet and numbered lists)')
        check(page.locator('.ai-bot script').count() == 0 and '<script>' in bot.inner_text(), f'[{dev}] HTML in an answer is shown as text, never run')
        check('GEMINI' in page.locator('.ai-bot .ai-who').last.inner_text().upper() and '58 questions left' in page.inner_text('#aiRemaining'), f'[{dev}] shows the AI name and questions left today', page.inner_text('#aiRemaining'))
        page.fill('#aiInput', 'And for 90% power?'); page.click('#aiSend'); page.wait_for_timeout(1200)
        msgs = seen[-1]['body']['messages']
        check(len(msgs) == 3 and msgs[1]['role'] == 'assistant' and msgs[2]['content'] == 'And for 90% power?' and 'Follow-up answer' in page.inner_text('#aiThread'), f'[{dev}] follow-up questions keep the conversation', [m['role'] for m in msgs])
        state['mode'] = 'limit'
        page.fill('#aiInput', 'One more'); page.click('#aiSend'); page.wait_for_timeout(1200)
        check('limit (60) has been reached' in page.inner_text('#aiStatus') and page.input_value('#aiInput') == 'One more' and page.locator('.ai-msg').count() == 4, f'[{dev}] a refused question shows the reason and keeps the typed text', page.inner_text('#aiStatus'))
        page.click('#aiNewChat'); page.wait_for_timeout(300)
        check(page.locator('.ai-msg').count() == 0, f'[{dev}] New chat clears the conversation')
        if dev == 'mobile':
            state['mode'] = 'ok'; page.fill('#aiInput', 'How do I calculate sample size for two proportions?'); page.click('#aiSend'); page.wait_for_timeout(1200); page.screenshot(path='/tmp/ai_chat.png', full_page=False)
        check(not errs, f'[{dev}] no page errors', errs)
        ctx.close()
    # Student: no Ask AI link
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}); page = ctx.new_page(); serve(page)
    page.add_init_script('window.__fakeStudent = true'); page.goto('https://ocued.test/#home'); page.wait_for_timeout(2500)
    check(not page.locator('a[data-page="admin-ai"]').first.is_visible() if page.locator('a[data-page="admin-ai"]').count() else True, '[student] Ask AI is not shown to students')
    page.goto('https://ocued.test/#admin-ai'); page.wait_for_timeout(1500)
    check(not page.is_visible('#aiForm'), '[student] opening the Ask AI address does not show the chat')
    ctx.close(); browser.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
