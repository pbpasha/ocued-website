// Unit + handler tests for the ORIE TypeScript code (supabase/functions/_shared/orie, orie-literature,
// orie-conference-scan). Node >= 22.18 (built-in TypeScript type stripping): node tests/orie/orie_lib.test.mjs
// No network: every provider / website is a FAKE fetch answering from fixtures shaped like the real APIs
// (PubMed efetch XML, Crossref works JSON, Europe PMC search JSON, schema.org JSON-LD, iCalendar, RSS).
// The fixtures are FICTIONAL test data, not real publications.
import { safeFetch, checkUrl, isIpLiteral, isPrivateAddress, parseRobots, robotsAllows, fetchRobots, NetError } from '../../supabase/functions/_shared/orie/net.ts';
import { normDoi, normPmid, normPmcid, normText, normPages, parseCitation, cleanText, groupResults } from '../../supabase/functions/_shared/orie/biblio.ts';
import { createHash } from 'node:crypto';
const sha256 = t => createHash('sha256').update(t, 'utf8').digest('hex');
import { parsePubmedXml, mapCrossref, mapEuropePmc, pubmedSearch, crossrefSearch, europePmcSearch, crossrefNotices, validateQuery, dateBound, dateRange, daysInMonth } from '../../supabase/functions/_shared/orie/providers.ts';
import { proposeChecks, previewOutcome, journalMatches, titleSimilarity, CHECK_KEYS } from '../../supabase/functions/_shared/orie/rvp.ts';
import { extractJsonLd, extractMicrodata, extractIcs, extractFeed, extractAny, extractTextListings } from '../../supabase/functions/_shared/orie/conference.ts';
import { handleLiterature } from '../../supabase/functions/orie-literature/handler.ts';
import { handleConferenceScan } from '../../supabase/functions/orie-conference-scan/handler.ts';
import { readFileSync } from 'node:fs';
import { pubmedTerm, newResearchTerm, searchUrl, summaryUrl, parseSearch, parseSummary, pubmedDate, findJournalItems, PUBMED_HOST } from '../../supabase/functions/_shared/orie/journals.ts';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail); } };
const rejects = async (p, code) => { try { await p; return false; } catch (e) { return e instanceof NetError && (!code || e.code === code) ? true : (console.log('   got', e?.code || e), false); } };

// ---------- fake network ----------
function fakeNet(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    for (const [pattern, handler] of routes) {
      if (typeof pattern === 'string' ? url === pattern || url.startsWith(pattern) : pattern.test(url)) {
        const r = await handler(url, init);
        if (r instanceof Response) return r;
        const { status = 200, body = '', type = 'application/json', headers = {} } = r;
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type, ...headers } });
      }
    }
    return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  };
  f.calls = calls;
  return f;
}
const noSleep = async () => {};

// =====================================================================
// net.ts: SSRF and fetch limits
// =====================================================================
check('net: IPv4, IPv6, decimal, hex and octal literals are IP literals', ['127.0.0.1', '[::1]', '::1', '2130706433', '0x7f000001', '0177.0.0.1', '10.1'].every(isIpLiteral) && !isIpLiteral('pubmed.ncbi.nlm.nih.gov'));
check('net: private / loopback / link-local / CGNAT / ULA / mapped addresses are private',
  ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.5.4', '192.168.1.1', '100.64.0.1', '0.0.0.0',
   '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '2001:0::1', '2001:db8::1',
   '2002:0a00:0001::1', '3fff::1'].every(isPrivateAddress)
  && !isPrivateAddress('130.14.29.110') && !isPrivateAddress('2607:f220:41e:4290::110')
  && !isPrivateAddress('2001:4860:4860::8888'));
for (const [u, code] of [['http://api.crossref.org/works', 'not_https'], ['https://user:pw@api.crossref.org/', 'credentials_in_url'],
  ['https://api.crossref.org:8443/', 'port_not_allowed'], ['https://127.0.0.1/', 'ip_literal'], ['https://[::1]/', 'ip_literal'],
  ['https://evil.example.com/', 'host_not_allowed'], ['https://api.crossref.org.evil.example.com/', 'host_not_allowed'], ['not a url', 'invalid_url']]) {
  let got = null; try { checkUrl(u, ['api.crossref.org']); } catch (e) { got = e.code; }
  check(`net: ${u} refused (${code})`, got === code, got);
}
{
  const f = fakeNet([['https://api.crossref.org/a', () => ({ status: 302, body: '', headers: { location: 'https://evil.example.com/steal' } })]]);
  check('net: a redirect to a host off the allowlist is refused (every hop checked)', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f }), 'redirect_blocked') && f.calls.length === 1);
}
{
  const f = fakeNet([['https://api.crossref.org/a', () => ({ status: 301, headers: { location: 'http://api.crossref.org/b' } })]]);
  check('net: a redirect downgrading to http is refused', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f }), 'redirect_blocked'));
}
{
  const f = fakeNet([['https://api.crossref.org/a', () => ({ status: 302, headers: { location: 'https://169.254.169.254/latest/meta-data' } })]]);
  check('net: a redirect to a cloud metadata IP is refused', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org', '169.254.169.254'], accept: ['application/json'] }, { fetch: f }), 'redirect_blocked'));
}
{
  const f = fakeNet([['https://api.crossref.org/a', () => ({ status: 302, headers: { location: '/b' } })], ['https://api.crossref.org/b', () => ({ body: { ok: 1 } })]]);
  const r = await safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f });
  check('net: a relative same-host redirect is followed and reported', r.url === 'https://api.crossref.org/b' && r.redirects.length === 1 && f.calls.every(c => c.init.redirect === 'manual'));
}
{
  const f = fakeNet([[/./, url => ({ status: 302, headers: { location: url + 'x' } })]]);
  check('net: redirect loops stop after maxRedirects', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'], maxRedirects: 3 }, { fetch: f }), 'too_many_redirects') && f.calls.length === 4);
}
{
  const f = fakeNet([[/./, () => ({ body: 'x' })]]);
  check('net: a host resolving to a private address is refused before any request (DNS check)',
    await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f, resolve: async () => ['93.184.216.34', '10.0.0.7'] }), 'private_address') && f.calls.length === 0);
}
{
  const f = fakeNet([[/./, () => ({ body: 'x'.repeat(5000) })]]);
  check('net: responses over maxBytes are cut off', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'], maxBytes: 1000 }, { fetch: f }), 'too_large'));
}
{
  const f = fakeNet([[/./, () => ({ body: '<html>', type: 'text/html' })]]);
  check('net: unexpected content types are refused', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f }), 'bad_content_type'));
}
{
  const f = async (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  check('net: a provider that never answers times out', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'], timeoutMs: 50 }, { fetch: f }), 'timeout'));
}
{
  const f = fakeNet([[/./, () => ({ status: 429, body: '', headers: { 'retry-after': '7' } })]]);
  let e = null; try { await safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f }); } catch (x) { e = x; }
  check('net: HTTP 429 is a rate_limited error with Retry-After', e?.code === 'rate_limited' && e.retryAfterSeconds === 7);
}
{
  const f = async () => { throw new TypeError('connection refused'); };
  check('net: a provider outage is a network error (no exception leaks)', await rejects(safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f }), 'network'));
}
{
  const f = fakeNet([[/./, () => ({ body: '{}' })]]);
  await safeFetch('https://api.crossref.org/a', { allowedHosts: ['api.crossref.org'], accept: ['application/json'] }, { fetch: f });
  check('net: requests send a generic User-Agent (no personal details)', /^OcuEd-ORIE\/1\.0/.test(f.calls[0].init.headers['User-Agent']) && !/@/.test(f.calls[0].init.headers['User-Agent']));
}
// robots.txt
{
  const rules = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/events$\n\nUser-agent: OcuEd-ORIE\nDisallow: /members\n');
  check('robots: our own group is used when present', !robotsAllows(rules, '/members/list') && robotsAllows(rules, '/private'));
  const star = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/events$\nDisallow: /*.ics$');
  check('robots: longest match wins, Allow wins ties, * and $ supported', !robotsAllows(star, '/private/x') && robotsAllows(star, '/private/events') && !robotsAllows(star, '/cal/all.ics') && robotsAllows(star, '/events'));
  const f404 = fakeNet([[/robots/, () => ({ status: 404, body: '', type: 'text/plain' })]]);
  check('robots: no robots.txt (404) = no restriction', robotsAllows(await fetchRobots(new URL('https://events.example.org/'), ['events.example.org'], { fetch: f404 }), '/anything'));
  const f500 = fakeNet([[/robots/, () => ({ status: 500, body: '', type: 'text/plain' })]]);
  check('robots: robots.txt unreachable (5xx) = do not crawl (fail closed)', !robotsAllows(await fetchRobots(new URL('https://events.example.org/'), ['events.example.org'], { fetch: f500 }), '/events'));
}

// =====================================================================
// biblio.ts
// =====================================================================
check('biblio: DOI normalisation (URL, doi: prefix, case, trailing punctuation)', normDoi('https://doi.org/10.1016/J.OPHTHA.2020.01.001.') === '10.1016/j.ophtha.2020.01.001' && normDoi('doi: 10.1000/ABC') === '10.1000/abc' && normDoi('11.1/x') === null);
check('biblio: PMID / PMCID normalisation', normPmid('PMID: 012345678') === '12345678' && normPmid('1234567890') === null && normPmid('12a') === null && normPmcid('pmc123') === 'PMC123' && normPmcid('x') === null);
check('biblio: page ranges are expanded (601-9 = 601-609) and dashes unified', normPages('601–9') === '601-609' && normPages('e123') === 'e123');
{
  const p = parseCitation('Example A, Second B, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-9. doi:10.1016/j.ophtha.2020.01.001. PMID: 12345678');
  check('biblio: a Vancouver citation is parsed without inventing fields', p.doi === '10.1016/j.ophtha.2020.01.001' && p.pmid === '12345678' && p.year === '2020' && p.volume === '127' && p.issue === '5' && p.pages === '601-609' && p.first_author === 'Example' && p.title === 'Glaucoma trial of a new drop' && p.journal === 'Ophthalmology', JSON.stringify(p));
  const q = parseCitation('Some loose text without structure');
  check('biblio: missing fields stay missing', Object.keys(q).length === 0, JSON.stringify(q));
}
check('biblio: provider text is stripped of markup (XSS-shaped titles become plain text)', cleanText('<jats:p>A <i>study</i><script>alert(1)</script> &amp; more</jats:p>') === 'A study alert(1) & more');
{
  const rec = (provider, id, m) => ({ provider, record_id: id, url: 'https://x', retrieved_at: '2026-01-01', metadata: m });
  const g = groupResults([
    rec('crossref', '10.1/a', { doi: '10.1/a', title: 'A trial', journal: 'Eye', year: '2020', authors: [{ family: 'Ex' }] }),
    rec('pubmed', '1', { doi: '10.1/a', pmid: '1', title: 'A trial.', journal: 'Eye (Lond)', year: '2020', authors: [{ family: 'Ex' }] }),
    rec('europepmc', 'MED:1', { pmid: '1', title: 'A trial', year: '2020', authors: [{ family: 'Ex' }] }),
    rec('crossref', '10.1/b', { doi: '10.1/b', title: 'A trial', year: '2020', authors: [{ family: 'Ex' }] }),
    rec('pubmed', '9', { pmid: '9', title: 'Other paper', year: '2021', authors: [{ family: 'Zed' }] }),
    rec('crossref', '10.1/c', { title: 'Other paper', year: '2021', authors: [{ family: 'Zed' }] }),
  ]);
  check('dedupe: DOI and PMID join records; a different DOI with the same title is NOT merged; title+author+year joins identifier-less records',
    g.length === 3 && g[0].records.length === 3 && g[1].records.length === 1 && g[2].records.length === 2 && g[2].matched_by === 'title_author_year', JSON.stringify(g.map(x => [x.key, x.records.length, x.matched_by])));
  check('dedupe: conflicting journal names are listed, not merged', Array.isArray(g[0].conflicts.journal) && g[0].conflicts.journal.length === 2 && !g[0].conflicts.title);
}

// =====================================================================
// providers.ts with fixtures
// =====================================================================
const PUBMED_XML = readFileSync(new URL('./fixtures/pubmed_efetch.xml', import.meta.url), 'utf8');
const CROSSREF_WORK = JSON.parse(readFileSync(new URL('./fixtures/crossref_work.json', import.meta.url), 'utf8'));
const EPMC = JSON.parse(readFileSync(new URL('./fixtures/europepmc_search.json', import.meta.url), 'utf8'));
{
  const [a, b] = parsePubmedXml(PUBMED_XML);
  check('pubmed: XML parsed (PMID, title, journal, volume/issue, pages, year, online year, authors in order, DOI, PMCID, abstract)',
    a.pmid === '12345678' && a.title === 'Glaucoma trial of a new drop' && a.journal === 'Ophthalmology' && a.volume === '127' && a.issue === '5' && a.pages === '601-609'
    && a.year === '2020' && a.online_year === '2019' && a.authors.map(x => x.family).join(',') === 'Example,Second' && a.doi === '10.1016/j.ophtha.2020.01.001'
    && a.pmcid === 'PMC7654321' && /^BACKGROUND: /.test(a.abstract), JSON.stringify(a));
  check('pubmed: retraction found through CommentsCorrections and the "Retracted Publication" type', b.notices?.some(n => n.type === 'retraction' && n.url === 'https://pubmed.ncbi.nlm.nih.gov/33333333/') && !a.notices);
  check('pubmed: entities decoded and markup removed in titles', b.title === 'Cataract & <surgery> outcomes', b.title);
  let threw = false; try { parsePubmedXml('<html>error page</html>'); } catch { threw = true; }
  check('pubmed: malformed XML (not a PubmedArticleSet) is rejected', threw);
}
{
  const m = mapCrossref(CROSSREF_WORK.message);
  check('crossref: work mapped (title, authors, journal, print vs online year, volume, issue, pages, abstract cleaned)',
    m.doi === '10.1016/j.ophtha.2020.01.001' && m.title === 'Glaucoma trial of a new drop' && m.year === '2020' && m.online_year === '2019' && m.journal === 'Ophthalmology'
    && m.pages === '601-609' && m.authors[0].family === 'Example' && m.abstract === 'Purpose: testing.' && !m.notices, JSON.stringify(m));
  const r = mapCrossref({ DOI: '10.1000/x', title: ['T'], 'updated-by': [{ type: 'retraction', DOI: '10.1000/ret', updated: { 'date-parts': [[2021, 3, 1]] } }] });
  check('crossref: an "updated-by" retraction becomes a notice with URL and date', r.notices?.[0]?.type === 'retraction' && r.notices[0].url === 'https://doi.org/10.1000/ret' && r.notices[0].date === '2021-03-01');
  const missing = mapCrossref({ DOI: '10.1000/y' });
  check('crossref: missing fields stay absent', Object.keys(missing).join(',') === 'doi');
}
{
  const m = mapEuropePmc(EPMC.resultList.result[0]);
  check('europepmc: result mapped', m.pmid === '12345678' && m.doi === '10.1016/j.ophtha.2020.01.001' && m.journal === 'Ophthalmology' && m.authors.length === 2);
}
check('query validation: kinds, lengths, DOI/PMID shape and date range', validateQuery({ kind: 'doi', q: 'nope' }) !== null && validateQuery({ kind: 'pmid', q: '12x' }) !== null
  && validateQuery({ kind: 'topic', q: 'a' }) !== null && validateQuery({ kind: 'topic', q: 'glaucoma', from: '2021', to: '2020' }) !== null
  && validateQuery({ kind: 'topic', q: 'glaucoma', from: '2019', to: '2020-12' }) === null && validateQuery({ kind: 'sql', q: 'x' }) !== null);

// ---- publication-date ranges (partial dates cover their whole period) ----
check('dates: YYYY covers the whole year (1 January to 31 December)', dateBound('2023', 'start') === '2023-01-01' && dateBound('2023', 'end') === '2023-12-31');
check('dates: February in a leap year ends on the 29th (2024, and 2000: divisible by 400)',
  dateBound('2024-02', 'start') === '2024-02-01' && dateBound('2024-02', 'end') === '2024-02-29' && dateBound('2000-02', 'end') === '2000-02-29');
check('dates: February in a non-leap year ends on the 28th (2023, and 1900: divisible by 100 but not 400)',
  dateBound('2023-02', 'end') === '2023-02-28' && dateBound('1900-02', 'end') === '1900-02-28' && dateBound('2100-02', 'end') === '2100-02-28');
check('dates: April (30 days) ends on the 30th; January and December (31 days) on the 31st',
  dateBound('2023-04', 'end') === '2023-04-30' && dateBound('2023-01', 'start') === '2023-01-01' && dateBound('2023-01', 'end') === '2023-01-31'
  && dateBound('2023-12', 'end') === '2023-12-31' && dateBound('2023-06', 'end') === '2023-06-30' && dateBound('2023-11', 'end') === '2023-11-30');
check('dates: every month of a year has the right length', [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].every((n, i) => daysInMonth(2023, i + 1) === n) && daysInMonth(2024, 2) === 29);
check('dates: a full date stays that exact day on both sides', dateBound('2024-02-29', 'start') === '2024-02-29' && dateBound('2024-02-29', 'end') === '2024-02-29'
  && dateBound('2023-04-15', 'start') === '2023-04-15' && dateBound('2023-04-15', 'end') === '2023-04-15');
check('dates: impossible dates are refused (30 February, 29 February 2023, 31 April, month 13 or 00, day 00, wrong shapes)',
  ['2024-02-30', '2023-02-29', '2023-04-31', '2023-13', '2023-00', '2023-01-00', '2023-1', '23', '2023/01', '2023-01-01T00:00', ''].every(v => dateBound(v, 'start') === null && dateBound(v, 'end') === null));
check('dates: a range normalises each side; an open side stays open',
  JSON.stringify(dateRange({ from: '2023-02', to: '2024-02' })) === '{"from":"2023-02-01","to":"2024-02-29"}'
  && JSON.stringify(dateRange({ to: '2023' })) === '{"from":null,"to":"2023-12-31"}' && JSON.stringify(dateRange({})) === '{"from":null,"to":null}');
check('dates: validation uses the normalised bounds (same month or year as from and to is valid; impossible dates refused)',
  validateQuery({ kind: 'topic', q: 'glaucoma', from: '2020', to: '2020-05' }) === null
  && validateQuery({ kind: 'topic', q: 'glaucoma', from: '2020-05', to: '2020' }) === null
  && validateQuery({ kind: 'topic', q: 'glaucoma', from: '2020-05', to: '2020-05' }) === null
  && validateQuery({ kind: 'topic', q: 'glaucoma', from: '2020-06', to: '2020-05-31' }) !== null
  && /real date/.test(validateQuery({ kind: 'topic', q: 'glaucoma', from: '2023-02-29' }))
  && /real date/.test(validateQuery({ kind: 'topic', q: 'glaucoma', to: '2023-04-31' })));
{
  const net = () => fakeNet([[/esearch/, () => ({ body: { esearchresult: { idlist: [] } } })], [/./, () => ({ body: { message: { items: [] }, resultList: { result: [] } } })]]);
  const q = { kind: 'topic', q: 'glaucoma', from: '2024-02', to: '2024-02' };
  const fp = net(); await pubmedSearch(q, { fetch: fp }, { sleep: noSleep });
  const fc = net(); await crossrefSearch(q, { fetch: fc });
  const fe = net(); await europePmcSearch(q, { fetch: fe });
  const up = decodeURIComponent(fp.calls[0].url.replace(/\+/g, ' ')), uc = decodeURIComponent(fc.calls[0].url), ue = decodeURIComponent(fe.calls[0].url.replace(/\+/g, ' '));
  check('dates: February 2024 reaches all three providers as 1 to 29 February (PubMed, Crossref, Europe PMC)',
    /"2024\/02\/01"\[Date - Publication\] : "2024\/02\/29"\[Date - Publication\]/.test(up)
    && /from-pub-date:2024-02-01,until-pub-date:2024-02-29/.test(uc) && /FIRST_PDATE:\[2024-02-01 TO 2024-02-29\]/.test(ue), [up, uc, ue].join(' | '));
  const q2 = { kind: 'topic', q: 'glaucoma', from: '2023-04', to: '2023-04-15' };
  const fe2 = net(); await europePmcSearch(q2, { fetch: fe2 });
  const fc2 = net(); await crossrefSearch(q2, { fetch: fc2 });
  check('dates: April 2023 starts on the 1st; an exact end date is kept (Europe PMC, Crossref)',
    /FIRST_PDATE:\[2023-04-01 TO 2023-04-15\]/.test(decodeURIComponent(fe2.calls[0].url.replace(/\+/g, ' ')))
    && /from-pub-date:2023-04-01,until-pub-date:2023-04-15/.test(decodeURIComponent(fc2.calls[0].url)));
  const fe3 = net(); await europePmcSearch({ kind: 'topic', q: 'glaucoma', from: '2023-02', to: '2023-02' }, { fetch: fe3 });
  const fp3 = net(); await pubmedSearch({ kind: 'topic', q: 'glaucoma', to: '2023-01' }, { fetch: fp3 }, { sleep: noSleep });
  check('dates: February 2023 ends on the 28th; an open start uses the open bound and January ends on the 31st',
    /FIRST_PDATE:\[2023-02-01 TO 2023-02-28\]/.test(decodeURIComponent(fe3.calls[0].url.replace(/\+/g, ' ')))
    && /"1800\/01\/01"\[Date - Publication\] : "2023\/01\/31"\[Date - Publication\]/.test(decodeURIComponent(fp3.calls[0].url.replace(/\+/g, ' '))));
}

// ---- raw response fingerprint vs parsed metadata fingerprint ----
{
  const xml = PUBMED_XML;
  const crBody = JSON.stringify({ message: { items: [CROSSREF_WORK.message] } });
  const f = fakeNet([[/efetch/, () => ({ body: xml, type: 'text/xml' })], [/api\.crossref\.org\/works\?/, () => ({ body: crBody })], [/ebi/, () => ({ body: EPMC })]]);
  const pm = await pubmedSearch({ kind: 'pmid', q: '12345678' }, { fetch: f }, { sleep: noSleep });
  const cr = await crossrefSearch({ kind: 'topic', q: 'glaucoma' }, { fetch: f });
  const ep = await europePmcSearch({ kind: 'topic', q: 'glaucoma' }, { fetch: f });
  const pmRec = pm.records[0], crRec = cr.records[0];
  check('fingerprint: a PubMed record carries the SHA-256 and byte size of the exact XML response it was parsed from',
    pmRec.response_sha256 === sha256(xml) && pmRec.response_bytes === Buffer.byteLength(xml) && pm.records.every(r => r.response_sha256 === sha256(xml)), pmRec.response_sha256);
  check('fingerprint: a Crossref search record carries the fingerprint of the search response (shared by every record in it)',
    crRec.response_sha256 === sha256(crBody) && crRec.response_bytes === Buffer.byteLength(crBody));
  check('fingerprint: Europe PMC records carry their response fingerprint; each outcome lists the responses it read',
    ep.records.every(r => r.response_sha256 === sha256(JSON.stringify(EPMC))) && pm.responses.length === 1 && pm.responses[0].sha256 === sha256(xml)
    && cr.responses[0].bytes === Buffer.byteLength(crBody) && !('text' in pm.responses[0]));
  check('fingerprint: the raw response fingerprint is distinguishable from a fingerprint of the parsed metadata',
    pmRec.response_sha256 !== sha256(JSON.stringify(pmRec.metadata)) && crRec.response_sha256 !== sha256(JSON.stringify(crRec.metadata)));
  const ff = fakeNet([[/./, () => ({ body: 'not json' })]]);
  const bad = await crossrefSearch({ kind: 'topic', q: 'glaucoma' }, { fetch: ff });
  check('fingerprint: a response that could not be parsed is still fingerprinted in the outcome (no records)',
    bad.status === 'error' && bad.records.length === 0 && bad.responses.length === 1 && bad.responses[0].sha256 === sha256('not json'));
}

const providerNet = () => fakeNet([
  [/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/esearch/, () => ({ body: { esearchresult: { idlist: ['12345678'] } } })],
  [/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/efetch/, () => ({ body: PUBMED_XML, type: 'text/xml' })],
  [/api\.crossref\.org\/works\?filter=updates/, () => ({ body: { message: { items: [] } } })],
  [/api\.crossref\.org\/works\/10\.1016/, () => ({ body: CROSSREF_WORK })],
  [/api\.crossref\.org\/works\?/, () => ({ body: { message: { items: [CROSSREF_WORK.message] } } })],
  [/www\.ebi\.ac\.uk\/europepmc/, () => ({ body: EPMC })],
]);
{
  const f = providerNet();
  const o = await pubmedSearch({ kind: 'title', q: 'Glaucoma trial', from: '2019', to: '2020' }, { fetch: f }, { sleep: noSleep });
  const esearch = decodeURIComponent(f.calls[0].url.replace(/\+/g, ' '));
  check('pubmed search: title + date range term, tool name, no email, results with provenance URL',
    o.status === 'ok' && o.records.length === 2 && /"Glaucoma trial"\[Title\]/.test(esearch) && /"2019\/01\/01"\[Date - Publication\] : "2020\/12\/31"\[Date - Publication\]/.test(esearch)
    && /tool=ocued-orie/.test(esearch) && !/email/.test(esearch) && o.records[0].url.startsWith('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi'), esearch);
  const f2 = providerNet();
  const o2 = await pubmedSearch({ kind: 'pmid', q: '12345678' }, { fetch: f2 }, { ncbiApiKey: 'free-key', sleep: noSleep });
  check('pubmed: PMID lookup goes straight to efetch; an optional NCBI key is sent but never stored in provenance', f2.calls.length === 1 && /api_key=free-key/.test(f2.calls[0].url) && !o2.records.some(r => /api_key/.test(r.url)));
  const f3 = fakeNet([[/./, () => ({ body: 'not json' })]]);
  const o3 = await pubmedSearch({ kind: 'topic', q: 'glaucoma' }, { fetch: f3 }, { sleep: noSleep });
  check('pubmed: malformed JSON -> provider error "malformed", no records', o3.status === 'error' && o3.error.code === 'malformed' && o3.records.length === 0);
}
{
  const f = providerNet();
  const o = await crossrefSearch({ kind: 'author', q: 'Example', from: '2019-01', to: '2020' }, { fetch: f });
  const u = decodeURIComponent(f.calls[0].url);
  check('crossref search: author query with date filters', o.status === 'ok' && o.records.length === 1 && /query\.author=Example/.test(u) && /filter=from-pub-date:2019-01-01,until-pub-date:2020-12-31/.test(u), u);
  const f404 = fakeNet([[/./, () => ({ status: 404, body: 'Resource not found.', type: 'text/plain' })]]);
  const o404 = await crossrefSearch({ kind: 'doi', q: '10.9999/does-not-exist' }, { fetch: f404 });
  check('crossref: an unknown DOI is an empty (ok) result, not an error', o404.status === 'ok' && o404.records.length === 0);
  check('crossref: PMID searches are skipped (Crossref has no PMIDs)', (await crossrefSearch({ kind: 'pmid', q: '1' }, { fetch: f })).status === 'skipped');
  const fr = fakeNet([[/./, () => ({ status: 503, body: '' })]]);
  const or = await crossrefSearch({ kind: 'topic', q: 'glaucoma' }, { fetch: fr });
  check('crossref: an outage / rate limit is reported per provider', or.status === 'error' && or.error.code === 'rate_limited');
  const fn = fakeNet([[/./, () => ({ body: { message: { items: [{ DOI: '10.1000/notice', title: ['Retraction: Glaucoma trial'], 'update-to': [{ DOI: '10.1016/j.ophtha.2020.01.001', type: 'retraction', updated: { 'date-parts': [[2022, 5, 2]] } }] }] } } })]]);
  const n = await crossrefNotices('10.1016/j.ophtha.2020.01.001', { fetch: fn });
  check('crossref: notices that update the DOI are found (retraction, URL, date, title)', n.notices.length === 1 && n.notices[0].type === 'retraction' && n.notices[0].url === 'https://doi.org/10.1000/notice' && n.notices[0].date === '2022-05-02' && /filter=updates/.test(decodeURIComponent(n.url)));
}
{
  const f = providerNet();
  const o = await europePmcSearch({ kind: 'title', q: 'Glaucoma trial', from: '2019', to: '2020' }, { fetch: f });
  const u = decodeURIComponent(f.calls[0].url).replace(/\+/g, ' ');
  check('europepmc search: TITLE query with FIRST_PDATE range', o.status === 'ok' && o.records[0].record_id === 'MED:12345678' && /TITLE:"Glaucoma trial"/.test(u) && /FIRST_PDATE:\[2019-01-01 TO 2020-12-31\]/.test(u), u);
}

// =====================================================================
// rvp.ts
// =====================================================================
const rec = (provider, m) => ({ provider, record_id: m.doi || m.pmid, url: 'https://x', retrieved_at: '2026-01-01', metadata: m });
const AUTH = [rec('crossref', mapCrossref(CROSSREF_WORK.message)), rec('pubmed', parsePubmedXml(PUBMED_XML)[0])];
const CIT = parseCitation('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-9. doi:10.1016/j.ophtha.2020.01.001');
{
  const c = proposeChecks(CIT, AUTH, { screened: true, notices: [], failures: [] });
  check('rvp: all ten checks proposed', CHECK_KEYS.every(k => c[k] && c[k].status));
  check('rvp: a correct citation -> all match/clear, PMID resolved from the record, preview VERIFIED (a person still decides)',
    CHECK_KEYS.every(k => ['match', 'clear'].includes(c[k].status)) && /resolved/.test(c.pmid.note) && previewOutcome(c, true, true) === 'VERIFIED', JSON.stringify(c));
  check('rvp: journal abbreviations compared word by word', journalMatches('Am J Ophthalmol', 'American journal of ophthalmology') && !journalMatches('Eye', 'Ophthalmology'));
  check('rvp: title similarity', titleSimilarity('Glaucoma trial of a new drop', 'Glaucoma trial of a new drop.') === 1 && titleSimilarity('A', 'B') === 0);
}
{
  const wrongYear = proposeChecks({ ...CIT, year: '2018', pages: '601-610' }, AUTH, { screened: true, notices: [], failures: [] });
  check('rvp: wrong year and pages -> mismatches, preview PARTIALLY VERIFIED', wrongYear.year.status === 'mismatch' && wrongYear.pages.status === 'mismatch' && previewOutcome(wrongYear, true, true) === 'PARTIALLY VERIFIED');
  const online = proposeChecks({ ...CIT, year: '2019' }, AUTH, { screened: true, notices: [], failures: [] });
  check('rvp: the online year is accepted and labelled as such', online.year.status === 'match' && /online/.test(online.year.note));
  const wrongDoi = proposeChecks({ ...CIT, doi: '10.1016/j.ophtha.2020.99.999' }, AUTH, { screened: true, notices: [], failures: [] });
  check('rvp: wrong DOI -> mismatch, preview UNVERIFIED', wrongDoi.doi.status === 'mismatch' && previewOutcome(wrongDoi, true, true) === 'UNVERIFIED');
  const fake = proposeChecks({ title: 'Completely invented paper', first_author: 'Nobody', year: '2021' }, [], { screened: false, notices: [], failures: ['no publication'] });
  check('rvp: nothing found (possibly fabricated) -> UNVERIFIED with explanations', fake.title.status === 'unavailable' && previewOutcome(fake, false, false) === 'UNVERIFIED');
  const ret = proposeChecks(CIT, AUTH, { screened: true, notices: [{ type: 'retraction', url: 'https://doi.org/10.1000/n', details: 'Retraction notice', source: 'crossref' }], failures: [] });
  check('rvp: a retraction notice -> RETRACTED OR CORRECTED', ret.retraction.status === 'notice' && previewOutcome(ret, true, true) === 'RETRACTED OR CORRECTED');
  const unscreened = proposeChecks(CIT, AUTH, { screened: false, notices: [], failures: ['Crossref notice search failed'] });
  check('rvp: screening failure -> integrity checks "unavailable" with the reason, never "clear"', unscreened.retraction.status === 'unavailable' && /failed/.test(unscreened.retraction.note) && previewOutcome(unscreened, true, false) === 'PARTIALLY VERIFIED');
  const epmcOnly = proposeChecks(CIT, [rec('europepmc', mapEuropePmc(EPMC.resultList.result[0]))], { screened: true, notices: [], failures: [] });
  check('rvp: Europe PMC records are ignored for verification', epmcOnly.title.status === 'unavailable' && /No authoritative record/.test(epmcOnly.title.note));
  const disagree = proposeChecks({ ...CIT, pmid: undefined }, [AUTH[0], rec('pubmed', { ...parsePubmedXml(PUBMED_XML)[0], pmid: '87654321' }), rec('pubmed', { ...parsePubmedXml(PUBMED_XML)[0] })], { screened: true, notices: [], failures: [] });
  check('rvp: authoritative records disagreeing on an identifier are never "resolved"', disagree.pmid.status === 'unavailable');
}

// =====================================================================
// conference.ts
// =====================================================================
{
  const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"x"},
    {"@type":"Event","name":"Test Society 12th Annual Conference 2027","startDate":"2027-03-05T09:00:00+05:30","endDate":"2027-03-07",
     "location":{"@type":"Place","name":"Test Convention Centre","address":{"addressLocality":"Testpur","addressRegion":"Test State","addressCountry":"IN"}},
     "organizer":{"name":"Test Ophthalmological Society"},"url":"/conf-2027","offers":{"url":"https://events.example.org/register","price":"5000","priceCurrency":"INR","validThrough":"2027-02-01"}}]}</script>
    <script type="application/ld+json">{ broken json </script></head></html>`;
  const items = extractJsonLd(html, 'https://events.example.org/events');
  const it = items[0];
  check('extract: JSON-LD Event fields with evidence for every field; malformed blocks skipped',
    items.length === 1 && it.fields.start_date === '2027-03-05' && it.fields.end_date === '2027-03-07' && it.fields.city === 'Testpur' && it.fields.venue === 'Test Convention Centre'
    && it.fields.official_website === 'https://events.example.org/conf-2027' && it.fields.registration_deadline === '2027-02-01' && it.fields.fees_text === 'INR 5000'
    && Object.keys(it.fields).every(k => it.evidence[k]?.snippet && it.evidence[k]?.locator), JSON.stringify(it));
  const bad = extractJsonLd('<script type="application/ld+json">{"@type":"Event","name":"X Meet","startDate":"2027-02-30","url":"javascript:alert(1)"}</script>', 'https://events.example.org/');
  check('extract: impossible dates and non-https URLs are left out, not guessed', bad[0].fields.start_date === undefined && bad[0].fields.official_website === undefined);
}
{
  const nested = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[{"item":{"@type":"Event","name":"Nested Congress 2028","startDate":"2028-02-10"}}],"@included":[{"@type":"Event","name":"Included Retina Summit 2028","startDate":"2028-03-12"}]}</script>';
  const found = extractJsonLd(nested, 'https://events.example.org/calendar');
  check('extract: nested JSON-LD itemListElement and @included events are discovered without flattening unrelated page dates',
    found.length === 2 && found.some(x => x.fields.name === 'Nested Congress 2028' && x.fields.start_date === '2028-02-10')
    && found.some(x => x.fields.name === 'Included Retina Summit 2028' && x.fields.start_date === '2028-03-12'), JSON.stringify(found));
}
{
  const micro = `<div itemscope itemtype="https://schema.org/Event">
    <h2 itemprop="name">Karnataka Retina Forum 2028</h2>
    <time itemprop="startDate" datetime="2028-05-04">4 May 2028</time>
    <time itemprop="endDate" datetime="2028-05-05">5 May 2028</time>
    <div itemprop="organizer" itemscope itemtype="https://schema.org/Organization"><span itemprop="name">Karnataka Retina Society</span></div>
    <div itemprop="location" itemscope itemtype="https://schema.org/Place"><span itemprop="name">Convention Hall</span>
      <div itemprop="address" itemscope itemtype="https://schema.org/PostalAddress">
        <span itemprop="addressLocality">Hubli</span><span itemprop="addressRegion">Karnataka</span><meta itemprop="addressCountry" content="India">
      </div>
    </div>
    <div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
      <a itemprop="url" href="https://events.example.org/register">Register</a>
      <meta itemprop="price" content="2500"><meta itemprop="priceCurrency" content="INR">
      <meta itemprop="validThrough" content="2028-04-20">
    </div>
  </div>`;
  const [event] = extractMicrodata(micro, 'https://events.example.org/events');
  check('extract: schema.org Event microdata reads explicit dates, organiser, venue, address and offer details with evidence',
    event?.extraction_method === 'html_rules' && event.fields.name === 'Karnataka Retina Forum 2028'
    && event.fields.start_date === '2028-05-04' && event.fields.end_date === '2028-05-05'
    && event.fields.organiser === 'Karnataka Retina Society' && event.fields.venue === 'Convention Hall'
    && event.fields.city === 'Hubli' && event.fields.state === 'Karnataka' && event.fields.country === 'India'
    && event.fields.registration_url === 'https://events.example.org/register' && event.fields.fees_text === 'INR 2500'
    && event.fields.registration_deadline === '2028-04-20'
    && Object.keys(event.fields).every(k => event.evidence[k]?.snippet && event.evidence[k]?.locator), JSON.stringify(event));
}
{
  const mixed = `<script type="application/ld+json">{"@type":"Event","name":"Shared Ophthalmology Congress 2028","startDate":"2028-06-10"}</script>
  <div itemscope itemtype="https://schema.org/Event"><span itemprop="name">Shared Ophthalmology Congress 2028</span>
  <time itemprop="startDate" datetime="2028-06-10">10 June</time><span itemprop="location" itemscope itemtype="https://schema.org/Place"><span itemprop="name">Main Auditorium</span></span></div>`;
  const merged = extractAny(mixed, 'text/html', 'https://events.example.org/events');
  check('extract: matching JSON-LD and microdata for the same named/date event are merged, preserving JSON-LD precedence and microdata evidence',
    merged.length === 1 && merged[0].extraction_method === 'jsonld' && merged[0].fields.venue === 'Main Auditorium'
    && merged[0].evidence.venue?.locator.startsWith('microdata'));
}

{
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Retina Update 2027\\, Testpur\r\nDTSTART;VALUE=DATE:20270410\r\nDTEND;VALUE=DATE:20270412\r\nLOCATION:Hall A\r\nURL:https://events.example.org/retina\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const [e] = extractIcs(ics, 'https://events.example.org/cal.ics');
  check('extract: iCalendar all-day event (exclusive DTEND -> last day), escapes decoded, raw line kept as evidence',
    e.fields.name === 'Retina Update 2027, Testpur' && e.fields.start_date === '2027-04-10' && e.fields.end_date === '2027-04-11' && e.evidence.start_date.snippet === 'DTSTART;VALUE=DATE:20270410', JSON.stringify(e));
}
{
  const rss = '<rss><channel><item><title>Cornea Club Meeting 2027</title><link>https://events.example.org/cornea</link><pubDate>Mon, 01 Feb 2027</pubDate></item></channel></rss>';
  const [r] = extractFeed(rss, 'https://events.example.org/feed');
  check('extract: RSS gives name and link; the publication date is NOT taken as the event date', r.fields.name === 'Cornea Club Meeting 2027' && r.fields.official_website === 'https://events.example.org/cornea' && r.fields.start_date === undefined);
  check('extract: dispatch by content type', extractAny(rss, 'application/rss+xml', 'https://e.example.org/').length === 1 && extractAny('x', 'image/png', 'https://e.example.org/').length === 0);
}

// =====================================================================
// Edge Function handlers (fake Supabase client + fake network)
// =====================================================================
function fakeDb({ admin = true, rpc = {}, tables = {} } = {}) {
  const calls = [];
  const db = {
    calls,
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'is_ocued_admin') return { data: admin, error: null };
      if (rpc[fn]) return rpc[fn](args);
      return { data: null, error: null };
    },
    from(table) {
      const q = { _t: table, select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
        maybeSingle: async () => ({ data: (tables[table] || [])[0] ?? null, error: null }) };
      calls.push({ from: table });
      return q;
    },
  };
  return db;
}
const env = (o = {}) => { const m = { OCUED_ALLOWED_ORIGINS: 'https://ocued.example', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'svc-should-never-be-used', ...o }; return { get: k => m[k] }; };
async function call(handler, { body, db = fakeDb(), net = providerNet(), auth = 'Bearer admin-jwt', origin = 'https://ocued.example', method = 'POST', envVars = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth; if (origin) headers.origin = origin;
  const clientArgs = [];
  const req = new Request('https://fn.example/x', { method, headers, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const res = await handler(req, { env: env(envVars), fetch: net, sleep: noSleep, createUserClient: (...a) => { clientArgs.push(a); return db; } });
  let json = null; try { json = await res.clone().json(); } catch {}
  return { res, json, db, net, clientArgs };
}
// CORS: the deployed Cloudflare Worker is trusted explicitly; unrelated origins remain refused.
{
  const allowed = await call(handleLiterature, { method: 'OPTIONS', origin: 'https://ocued-site.eeyeboizz.workers.dev' });
  check('CORS: deployed OcuEd Workers origin receives a valid preflight response',
    allowed.res.status === 204 && allowed.res.headers.get('access-control-allow-origin') === 'https://ocued-site.eeyeboizz.workers.dev');
  const refused = await call(handleLiterature, { method: 'OPTIONS', origin: 'https://untrusted.example' });
  check('CORS: an unlisted origin is refused before a POST can be sent',
    refused.res.status === 403 && refused.json?.error?.includes('exact site origin'));
}
const SEARCH = { action: 'search', query: { kind: 'title', q: 'Glaucoma trial of a new drop' } };
{
  const r = await call(handleLiterature, { body: SEARCH, db: fakeDb({ admin: false }) });
  check('literature: a non-admin is refused before ANY provider request', r.res.status === 403 && r.net.calls.length === 0);
  const r2 = await call(handleLiterature, { body: SEARCH, auth: null });
  check('literature: no login -> 401, no request', r2.res.status === 401 && r2.net.calls.length === 0);
  const r3 = await call(handleLiterature, { body: SEARCH, origin: 'https://evil.example' });
  check('literature: a foreign origin -> 403, no request', r3.res.status === 403 && r3.net.calls.length === 0);
  const r4 = await call(handleLiterature, { body: { action: 'search', query: { kind: 'doi', q: 'nope' } } });
  check('literature: invalid query -> 400, no request', r4.res.status === 400 && r4.net.calls.length === 0);
}
{
  const ingested = [];
  const db = fakeDb({ rpc: {
    orie_cached_search: () => ({ data: null, error: null }),
    orie_ingest_record: a => { ingested.push(a); return { data: '11111111-1111-4111-8111-11111111111' + (a.p_provider === 'europepmc' ? '2' : '1'), error: null }; },
    orie_record_search: () => ({ data: 'search-1', error: null }),
  }, tables: { orie_source_records: [{ id: 'rec-1' }] } });
  const r = await call(handleLiterature, { body: SEARCH, db });
  check('literature: search -> 200 with all three providers, records stored with provider, record id, URL and time',
    r.res.status === 200 && r.json.status === 'complete' && ingested.length === 4 && ingested.every(a => a.p_url.startsWith('https://') && a.p_retrieved_at && a.p_record_id), JSON.stringify(r.json?.providers));
  check('literature: every stored record carries the raw response fingerprint (SHA-256 and size) from safeFetch',
    ingested.every(a => /^[0-9a-f]{64}$/.test(a.p_response_sha256) && Number.isInteger(a.p_response_bytes) && a.p_response_bytes > 0)
    && ingested.every(a => a.p_response_sha256 !== sha256(JSON.stringify(a.p_metadata))), JSON.stringify(ingested.map(a => [a.p_provider, a.p_response_sha256, a.p_response_bytes])));
  check('literature: the saved search keeps the fingerprint of each provider response it read (not the bodies)',
    r.db.calls.some(c => c.fn === 'orie_record_search' && ['pubmed', 'crossref', 'europepmc'].every(p => (c.args.p_provider_results[p].responses || []).length > 0
      && c.args.p_provider_results[p].responses.every(x => /^[0-9a-f]{64}$/.test(x.sha256) && x.bytes > 0 && x.url.startsWith('https://') && !('text' in x) && !('body' in x)))));
  check('literature: the caller JWT and the publishable key are used, never the service-role key', JSON.stringify(r.clientArgs[0]) === JSON.stringify(['Bearer admin-jwt', 'https://x.supabase.co', 'anon-key']));
  check('literature: the admin check happens before the first provider request', r.db.calls[0].fn === 'is_ocued_admin');
  check('literature: results are grouped conservatively and say a search is not verification', Array.isArray(r.json.groups) && /not verification/.test(r.json.protocol_note));
  check('literature: the search is cached with a SHA-256 key', r.db.calls.some(c => c.fn === 'orie_record_search' && /^[0-9a-f]{64}$/.test(c.args.p_query_key)));
  check('literature: provider status recorded for each provider', ['pubmed', 'crossref', 'europepmc'].every(p => r.db.calls.some(c => c.fn === 'orie_record_provider_status' && c.args.p_provider === p && c.args.p_ok === true)));
}
{
  const db = fakeDb({ rpc: { orie_cached_search: () => ({ data: { id: 's1', status: 'complete', publication_ids: ['p1'] }, error: null }) } });
  const r = await call(handleLiterature, { body: SEARCH, db });
  check('literature: a cached complete search is returned without contacting providers', r.res.status === 200 && r.json.cached === true && r.net.calls.length === 0);
}
{
  const net = fakeNet([[/eutils/, () => ({ status: 429, body: '', headers: { 'retry-after': '2' } })], [/crossref/, async () => { throw new TypeError('down'); }], [/ebi/, () => ({ body: EPMC })]]);
  const db = fakeDb({ rpc: { orie_ingest_record: () => ({ data: 'pub', error: null }) }, tables: { orie_source_records: [{ id: 'r' }] } });
  const r = await call(handleLiterature, { body: SEARCH, db, net });
  check('literature: rate-limited and failing providers -> partial result, errors reported per provider, status recorded as failures',
    r.res.status === 200 && r.json.status === 'partial' && r.json.providers.pubmed.error.code === 'rate_limited' && r.json.providers.crossref.error.code === 'network'
    && r.db.calls.some(c => c.fn === 'orie_record_provider_status' && c.args.p_provider === 'crossref' && c.args.p_ok === false), JSON.stringify(r.json?.providers));
  const allDown = await call(handleLiterature, { body: SEARCH, db: fakeDb(), net: fakeNet([[/./, async () => { throw new TypeError('down'); }]]) });
  check('literature: all providers down -> status failed (not cached as complete)', allDown.json.status === 'failed' && allDown.db.calls.some(c => c.fn === 'orie_record_search' && c.args.p_status === 'failed'));
}
// verify
const REF = { id: '22222222-2222-4222-8222-222222222222', original_citation: 'Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-9. doi:10.1016/j.ophtha.2020.01.001', parsed: {} };
{
  const db = fakeDb({ rpc: { orie_ingest_record: () => ({ data: '33333333-3333-4333-8333-333333333333', error: null }) }, tables: { orie_references: [REF], orie_source_records: [{ id: 'rec-x' }] } });
  const r = await call(handleLiterature, { body: { action: 'verify', reference_id: REF.id }, db });
  const p = r.json?.proposal;
  check('verify: DOI resolved on Crossref and PubMed, both records compared, screening ran, preview VERIFIED',
    r.res.status === 200 && p.publication_id === '33333333-3333-4333-8333-333333333333' && p.source_record_ids.length === 2 && p.integrity_screened === true && p.preview_outcome === 'VERIFIED'
    && p.identifiers.pmid_resolved === '12345678', JSON.stringify(r.json).slice(0, 600));
  check('verify: the handler only PROPOSES: it never records an attempt or a decision',
    !r.db.calls.some(c => c.fn === 'orie_record_attempt' || c.fn === 'orie_decide') && /Nothing is verified automatically/.test(r.json.note));
  check('verify: Europe PMC is not consulted for verification', !r.net.calls.some(c => /ebi\.ac\.uk/.test(c.url)));
  check('verify: every step is timestamped for the audit trail', ['extraction', 'search', 'comparison', 'integrity_screening'].every(s => p.steps.some(x => x.step === s && x.at)));
}
{
  const net = fakeNet([[/updates/, () => ({ status: 500, body: '' })], [/api\.crossref\.org\/works\/10/, () => ({ body: CROSSREF_WORK })], [/eutils.*esearch/, () => ({ body: { esearchresult: { idlist: ['12345678'] } } })], [/eutils.*efetch/, () => ({ body: PUBMED_XML, type: 'text/xml' })]]);
  const db = fakeDb({ rpc: { orie_ingest_record: () => ({ data: '33333333-3333-4333-8333-333333333333', error: null }) }, tables: { orie_references: [REF], orie_source_records: [{ id: 'rec-x' }] } });
  const r = await call(handleLiterature, { body: { action: 'verify', reference_id: REF.id }, db, net });
  check('verify: a failed retraction screen is reported and caps the preview at PARTIALLY VERIFIED',
    r.json.proposal.integrity_screened === false && r.json.proposal.checks.retraction.status === 'unavailable' && r.json.proposal.preview_outcome === 'PARTIALLY VERIFIED');
}
{
  const db = fakeDb({ tables: { orie_references: [{ ...REF, original_citation: 'Nobody Z. An invented paper title. Fake J. 2021.' }] } });
  const net = fakeNet([[/esearch/, () => ({ body: { esearchresult: { idlist: [] } } })], [/crossref/, () => ({ body: { message: { items: [] } } })]]);
  const r = await call(handleLiterature, { body: { action: 'verify', reference_id: REF.id }, db, net });
  check('verify: a reference that cannot be found -> no publication, preview UNVERIFIED', r.json.proposal.publication_id === null && r.json.proposal.preview_outcome === 'UNVERIFIED');
  const r2 = await call(handleLiterature, { body: { action: 'verify', reference_id: 'x' }, db });
  check('verify: invalid id -> 400 without any request', r2.res.status === 400 && r2.net.calls.length === 0);
}
// conference scan
const SRC = '44444444-4444-4444-8444-444444444444';
const scanCfg = (o = {}) => ({ scan_id: 'scan-1', base_url: 'https://events.example.org/', feed_url: null, scan_urls: ['https://events.example.org/events', 'https://events.example.org/private/list'], allowed_hosts: ['events.example.org'], access_method: 'jsonld', last_content_hash: null, ...o });
const EVENT_HTML = '<script type="application/ld+json">{"@type":"Event","name":"Test Society 12th Annual Conference 2027","startDate":"2027-03-05"}</script>';
{
  const r = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db: fakeDb({ admin: false }), net: fakeNet([]) });
  check('scan: a non-admin is refused before any request and before the scan starts', r.res.status === 403 && r.net.calls.length === 0 && !r.db.calls.some(c => c.fn === 'orie_start_scan'));
  const refused = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db: fakeDb({ rpc: { orie_start_scan: () => ({ data: null, error: { code: '42501', message: 'This source is not enabled' } }) } }), net: fakeNet([]) });
  check('scan: a source the database refuses (not attested / reviewed / enabled) -> no request', refused.res.status === 403 && refused.net.calls.length === 0);
  const limited = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db: fakeDb({ rpc: { orie_start_scan: () => ({ data: null, error: { code: '54000', message: 'rate limit' } }) } }), net: fakeNet([]) });
  check('scan: the database rate limit -> 429, no request', limited.res.status === 429 && limited.net.calls.length === 0);
}
{
  const ingested = [];
  const db = fakeDb({ rpc: { orie_start_scan: () => ({ data: scanCfg(), error: null }), orie_ingest_discovery: a => { ingested.push(a.p_item); return { data: { discovery_id: 'd1' }, error: null }; } } });
  const net = fakeNet([
    [/robots\.txt$/, () => ({ body: 'User-agent: *\nDisallow: /private', type: 'text/plain' })],
    [/\/events$/, () => ({ body: EVENT_HTML, type: 'text/html' })],
    [/\/private/, () => ({ body: EVENT_HTML, type: 'text/html' })],
  ]);
  const r = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db, net });
  check('scan: robots.txt is honoured (disallowed page never requested)', !net.calls.some(c => /\/private/.test(c.url)) && r.json.errors.some(e => e.code === 'robots_disallowed'));
  check('scan: discoveries are sent with evidence, a SHA-256 page hash and the extractor version; nothing is published',
    ingested.length === 1 && ingested[0].evidence.name && /^[0-9a-f]{64}$/.test(ingested[0].content_hash) && ingested[0].extractor_version && /not published/.test(r.json.note));
  check('scan: the scan is finished as partial with its errors', r.db.calls.some(c => c.fn === 'orie_finish_scan' && c.args.p_status === 'partial' && c.args.p_errors.length === 1));
}
{
  const ingested = [];
  const html = '<div itemscope itemtype="https://schema.org/Event"><h2 itemprop="name">Microdata Ophthalmology Summit 2029</h2><time itemprop="startDate" datetime="2029-01-15">15 Jan 2029</time></div>';
  const db = fakeDb({ rpc: {
    orie_start_scan: () => ({ data: scanCfg({ scan_urls: ['https://events.example.org/events'] }), error: null }),
    orie_ingest_discovery: a => { ingested.push(a.p_item); return { data: { discovery_id: 'microdata-1' }, error: null }; }
  } });
  const net = fakeNet([[/robots\.txt$/, () => ({ status: 404, body: '', type: 'text/plain' })], [/\/events$/, () => ({ body: html, type: 'text/html' })]]);
  const r = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db, net });
  check('scan: HTML microdata reaches the ingestion RPC as evidence-backed html_rules discovery',
    r.res.status === 200 && r.json.items_found === 1 && ingested.length === 1
    && ingested[0].extraction_method === 'html_rules' && ingested[0].fields.start_date === '2029-01-15'
    && ingested[0].evidence.start_date?.snippet && ingested[0].extractor_version === 'orie-conf-1.2', JSON.stringify(ingested[0]));
}

{
  const db = fakeDb({ rpc: { orie_start_scan: () => ({ data: scanCfg({ scan_urls: ['https://events.example.org/events'] }), error: null }) } });
  const net = fakeNet([[/robots\.txt$/, () => ({ status: 404, body: '', type: 'text/plain' })], [/\/events$/, () => ({ status: 302, body: '', headers: { location: 'https://evil.example.com/events' } })]]);
  const r = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db, net });
  check('scan: a redirect off the source allowlist is refused and recorded; the scan is finished as failed',
    !net.calls.some(c => /evil/.test(c.url)) && r.json.errors.some(e => e.code === 'redirect_blocked') && r.db.calls.some(c => c.fn === 'orie_finish_scan' && c.args.p_status === 'failed'));
}
{
  const db = fakeDb({ rpc: { orie_start_scan: () => ({ data: scanCfg({ scan_urls: ['https://events.example.org/events'] }), error: null }), orie_ingest_discovery: () => ({ data: null, error: { message: 'An item needs a conference name with evidence' } }) } });
  const net = fakeNet([[/robots\.txt$/, () => ({ status: 404, body: '', type: 'text/plain' })], [/\/events$/, () => ({ body: EVENT_HTML, type: 'text/html' })]]);
  const r = await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db, net });
  check('scan: an item the database refuses is reported (not silently dropped)', r.json.errors.some(e => e.code === 'not_stored') && r.json.status === 'partial');
}
{
  let finishes = 0;
  const db = fakeDb({ rpc: { orie_start_scan: () => ({ data: scanCfg({ scan_urls: ['https://events.example.org/events'] }), error: null }),
    orie_finish_scan: () => { if (finishes++ === 0) throw new Error('connection lost'); return { data: null, error: null }; } } });
  const net = fakeNet([[/robots\.txt$/, () => ({ status: 404, body: '', type: 'text/plain' })], [/\/events$/, () => ({ body: EVENT_HTML, type: 'text/html' })]]);
  let threw = false; try { await call(handleConferenceScan, { body: { action: 'scan', source_id: SRC }, db, net }); } catch { threw = true; }
  check('scan: an unexpected crash still closes the scan as failed', threw && db.calls.filter(c => c.fn === 'orie_finish_scan').at(-1).args.p_status === 'failed');
}


{
  // Plain-text calendar listings (AIOS events page and APAO congress calendar layouts).
  const aios = `<div><span>Dec 18</span><h4><a href="/e1">BOSCON 2026 (Bihar Ophthalmological Society Annual Conference)</a></h4><p><b>from</b> 18-12-2026 <b>-</b> 20-12-2026</p><p>Bihar Ophthalmological Society Annual Conference,Patna</p></div>
  <div><span>Feb 18</span><h4>AIOC 2027 - 85th Annual Conference of All India Ophthalmological Society</h4><p><b>from</b> 18-02-2027 <b>-</b> 21-02-2027</p><p>AIOC 2027 - 85th Annual Conference of All India Ophthalmological Society Mahatma Mandir, Gandhi Nagar, Gujarat</p></div>
  <div><span>Feb 18</span><h4>AIOC 2027 - 85th Annual Conference of All India Ophthalmological Society</h4><p>from 18-02-2027 - 21-02-2027</p></div>
  <p>Copyright 2015-24. Page updated 12-03-2026.</p><script>var x = "from 01-01-2027 - 02-01-2027";</script>`;
  const items = extractAny(aios, 'text/html', 'https://www.aios.org/aios-events1.php');
  check('extract: AIOS-style listing reads name, exact dates and venue, de-duplicates, ignores scripts and lone dates',
    items.length === 2 && items[0].fields.name.startsWith('BOSCON 2026') && items[0].fields.start_date === '2026-12-18' && items[0].fields.end_date === '2026-12-20' && items[0].fields.city === 'Patna'
    && items[1].fields.city === 'Gandhi Nagar' && items[1].fields.state === 'Gujarat' && items[1].fields.venue === 'Mahatma Mandir, Gandhi Nagar, Gujarat'
    && items.every(i => i.extraction_method === 'html_rules' && Object.keys(i.fields).every(k => i.evidence[k]?.snippet && i.evidence[k]?.locator)), JSON.stringify(items.map(i => i.fields)));
  const apao = `<ul><li><strong>APAO 2027</strong><br>Singapore<br>March 18 – 21, 2027</li><li>AAO Mid-Year Forum<br>Washington, D.C.<br>April 7-10, 2027</li><li>Winter Meeting<br>Gold Coast, Australia<br>December 30 – January 2, 2028</li></ul>`;
  const a = extractTextListings(apao, 'https://apaophth.org/congress/calendar/');
  check('extract: APAO-style listing (name, place, "Month D – D, YYYY") including a range that crosses the new year',
    a.length === 3 && a[0].fields.name === 'APAO 2027' && a[0].fields.start_date === '2027-03-18' && a[0].fields.end_date === '2027-03-21' && a[0].fields.city === 'Singapore'
    && a[1].fields.city === 'Washington' && !a[1].fields.country && a[2].fields.start_date === '2027-12-30' && a[2].fields.end_date === '2028-01-02', JSON.stringify(a.map(i => i.fields)));
  check('extract: invalid or reversed ranges are never read', extractTextListings('<p>Bad Event</p><p>from 31-02-2027 - 02-03-2027</p><p>Reverse Event</p><p>from 10-03-2027 - 02-03-2027</p>', 'https://x.org/').length === 0);
  check('extract: structured data still takes precedence over text listings',
    extractAny('<script type="application/ld+json">{"@type":"Event","name":"Structured Congress","startDate":"2028-06-10"}</script><p>Other</p><p>from 18-12-2026 - 20-12-2026</p>', 'text/html', 'https://x.org/').map(i => i.extraction_method).join() === 'jsonld');
}


{
  // Journal updates (PubMed metadata only).
  const term = pubmedTerm();
  check('journals: the PubMed query covers the chosen journals, strong study types and broad ophthalmology trials, and excludes errata and letters',
    ['"Indian J Ophthalmol"[ta]', '"JAMA Ophthalmol"[ta]', '"J Cataract Refract Surg"[ta]', 'randomized controlled trial[pt]', 'meta-analysis[pt]', 'eye diseases[mh]', 'NOT (erratum[pt]'].every(x => term.includes(x)));
  const su = new URL(searchUrl(14, 40));
  check('journals: search URL is https on the NCBI host with JSON, date window and tool name',
    su.protocol === 'https:' && su.hostname === PUBMED_HOST && su.searchParams.get('retmode') === 'json' && su.searchParams.get('reldate') === '14' && su.searchParams.get('tool') === 'ocued-orie');
  check('journals: new research from the watched journals is found without a study-type label, only with an abstract',
    ['"Indian J Ophthalmol"[ta]', 'hasabstract', 'NOT (erratum[pt]', 'NOT case reports[pt]'].every(x => newResearchTerm().includes(x)) && !newResearchTerm().includes('randomized') && !newResearchTerm().includes('[mh]'));
  check('journals: results are not sorted by issue date (future issues would hide new articles)', !su.searchParams.has('sort'));
  check('journals: search ids are validated and capped', JSON.stringify(parseSearch({ esearchresult: { idlist: ['39976940', 'x1', '36786791'] } })) === '["39976940","36786791"]' && parseSearch({}).length === 0);
  check('journals: PubMed dates parsed from sortpubdate, then pubdate', pubmedDate('2025/04/01 00:00', '2025 Apr') === '2025-04-01' && pubmedDate(null, '2023 Feb 14') === '2023-02-14' && pubmedDate(null, '2024') === '2024-01-01' && pubmedDate(null, 'Spring') === null);
  check('journals: a future issue date gives way to the online or PubMed date', pubmedDate('2027/01/01 00:00', '2027 Jan', '2026 Dec 10', [{ pubstatus: 'entrez', date: '2026/12/16 06:00' }]) === '2026-12-10'
    && pubmedDate('2027/01/01 00:00', '2027 Jan-Feb', '', [{ pubstatus: 'received', date: '2026/01/02 00:00' }, { pubstatus: 'entrez', date: '2026/12/16 06:00' }]) === '2026-12-16'
    && pubmedDate('2025/04/01 00:00', '2025 Apr', '', [{ pubstatus: 'entrez', date: '2025/05/03 00:00' }]) === '2025-04-01');
  const summary = { result: { uids: ['39976940', '1', '36786791'],
    '39976940': { title: 'Semaglutide and Nonarteritic Anterior Ischemic Optic Neuropathy.', fulljournalname: 'JAMA ophthalmology', sortpubdate: '2025/04/01 00:00', pubdate: '2025 Apr 1',
      authors: [{ name: 'Cai CX' }, { name: 'Hribar M' }, { name: 'Baxter S' }, { name: 'Goetz K' }], pubtype: ['Journal Article', 'Multicenter Study'],
      articleids: [{ idtype: 'pubmed', value: '39976940' }, { idtype: 'doi', value: '10.1001/jamaophthalmol.2024.6555' }] },
    '1': { title: 'x' },
    '36786791': { title: 'Effect of <i>Low-Concentration</i> Atropine', source: 'JAMA', pubdate: '2023 Feb 14', authors: [], pubtype: ['Randomized Controlled Trial'], articleids: [{ idtype: 'doi', value: 'not a doi' }] } } };
  const items = parseSummary(summary);
  check('journals: summaries become metadata-only candidates (title cleaned, 3 authors + et al., DOI checked, no abstract)',
    items.length === 2 && items[0].title === 'Semaglutide and Nonarteritic Anterior Ischemic Optic Neuropathy' && items[0].authors === 'Cai CX, Hribar M, Baxter S, et al.'
    && items[0].doi === '10.1001/jamaophthalmol.2024.6555' && items[0].pub_date === '2025-04-01' && items[1].title === 'Effect of Low-Concentration Atropine'
    && items[1].doi === null && items[1].journal === 'JAMA' && !('abstract' in items[0]), JSON.stringify(items));
  const calls = [];
  const net = { fetch: async (u) => { calls.push(u); const body = u.includes('esearch') ? JSON.stringify({ esearchresult: { idlist: ['39976940'] } }) : JSON.stringify(summary);
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=UTF-8' } }); } };
  const noWait = async () => {};
  const found = await findJournalItems(net, noWait);
  check('journals: lookup makes two searches (60 days labelled, 14 days new research) and one summary to NCBI only', calls.length === 3
    && new URL(calls[0]).searchParams.get('reldate') === '60' && new URL(calls[1]).searchParams.get('reldate') === '14' && calls.every(u => new URL(u).hostname === PUBMED_HOST) && found.length === 2);
  const empty = await findJournalItems({ fetch: async () => new Response(JSON.stringify({ esearchresult: { idlist: [] } }), { headers: { 'content-type': 'application/json' } }) }, noWait);
  check('journals: no new articles means no summary request', empty.length === 0);
  const many = Array.from({ length: 80 }, (_, i) => String(1000 + i)), asked = [];
  await findJournalItems({ fetch: async (u) => { if (u.includes('esummary')) asked.push(new URL(u).searchParams.get('id').split(','));
    return new Response(JSON.stringify(u.includes('esearch') ? { esearchresult: { idlist: many } } : { result: { uids: [] } }), { headers: { 'content-type': 'application/json' } }); } }, noWait);
  check('journals: an article in both searches is read once, 50 summaries at a time', asked.length === 2 && asked[0].length === 50 && asked[1].length === 30);
}

console.log(`RESULT orie_lib: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
