# ORIE Conference Source Policy Review — 15 December 2026

## Purpose and limits

This is a preliminary public-policy review of the eight conference-source candidates currently registered in production. It is not legal advice, does not replace a source owner's written permission, and does not constitute OcuEd administrator attestations. No source was enabled and no policy-review fields were written to Supabase as part of this review.

The production scanner requires an administrator's official-source attestation, an affirmative robots.txt review, an affirmative terms-of-use review, and an enabled source record before a source can run. Keep this fail-closed design.

## Candidate review

| Registry source | Public evidence located | Preliminary disposition |
|---|---|---|
| AIOS Meetings Calendar | AIOS identifies aios.org as its official site and publishes a meetings calendar. Its terms restrict reproducing/distributing protected site material without permission. [Terms](https://www.aios.org/article-72-tc.php) · [Calendar](https://aios.org/aios-events1.php) | Manual/link-only pending written clarification. Public terms do not establish permission for automated extraction. |
| Karnataka Ophthalmic Society (KOS) | KOS identifies itself as the Karnataka Ophthalmic Society and has a terms page describing use of its site. [Terms](https://kosonline.org/terms-conditions/) · [Official site](https://kosonline.org/) | Hold for human review. The terms reviewed do not clearly grant automated collection rights. |
| Tamil Nadu Ophthalmic Association (TNOA) | TNOA terms state hosted files remain under their authors' copyright and that site content may not be copied/reused without express written permission, subject to stated licensing exceptions. [Terms](https://tnoa.info/terms-and-conditions/) | Do not enable automated content extraction without documented permission/licence for the exact fields and method. |
| Vitreo Retina Society of India (VRSI) | VRSI terms describe the service as for personal use of members. [Terms](https://vrsi.in/terms-and-conditions/) | Hold; do not assume automated third-party reuse is permitted. Seek written permission or manually link to official announcements. |
| American Academy of Ophthalmology (AAO) | AAO terms expressly prohibit web crawlers, web robots and similar automated devices, with a limited exception for general-purpose search engines/public archives. [Terms](https://www.aao.org/terms-of-service) | Do not crawl. Use manual/link-only records or a permitted official feed/API if AAO expressly provides one for this purpose. |
| Asia-Pacific Academy of Ophthalmology (APAO) | APAO publishes website terms of use. [Terms](https://apaophth.org/terms-of-use-of-the-apao-web-site/) | Hold for human review. The public terms page found does not establish permission for ORIE automated extraction. |
| Pan-American Association of Ophthalmology (PAAO) | A reliable current policy/robots determination was not established in this review. | Unreviewed — keep disabled. |
| Young Ophthalmologists' Society of India (YOSI) | YOSI terms prohibit scraping or bulk copying of directory data and restrict redistribution of member-only resources. [Terms](https://yosi.in/terms.html) | Do not scrape or bulk-copy. Ask YOSI whether a narrowly scoped public-event feed/API or permission is available; otherwise manual/link-only. |

## Robots.txt and runtime checks

A web-search result is not proof of current robots.txt permission. The scanner itself fetches robots.txt and fails closed when it cannot establish permission. Before any source is enabled, an administrator must review current robots.txt for the exact configured paths, record the result and notes in the admin workspace, and re-check after source URL/path changes.

This review did not establish affirmative robots.txt permission for any of the eight candidates. Therefore none is recommended for enabling on the basis of this document alone.

## Safe operating policy

1. Keep all eight production source records disabled until the source owner, exact URLs/hosts, robots.txt, and terms/licence are reviewed.
2. Prefer official RSS/iCal/API feeds explicitly offered for public reuse. Do not bypass login, paywalls, bot controls, rate limits, or access restrictions.
3. Where permission is unclear or prohibited, use manual entry of event facts supplied by an administrator and link to the organiser's official page. Do not copy protected page text, images, attendee/member data, or full event descriptions.
4. Store field-level evidence and source URLs for every discovery. Treat extracted content as untrusted.
5. Require human verification of dates and official source, duplicate review, explicit approval, and a separate publish action. A scan must never publish.
6. Revisit policy when terms, robots.txt, hosts, feeds, or scan paths change. Existing database guards reset attestations and policy review when source URLs/hosts change.

## Production state observed

At review time the production database had eight candidate sources, zero enabled sources, zero discoveries, and zero ORIE conference records. The six-hour scheduler was active, but its due-source query only selects sources that are enabled, officially attested, affirmatively robots/terms reviewed, and not manual-only. The safe current state is therefore: scheduler active; no automated source scans eligible.

## Next administrator action

Use ORIE → Conference Intelligence → Sources to review each source individually. Only an authorised administrator should record official-source attestation and policy decision. For candidates marked do-not-crawl/hold, leave automated scanning disabled and use manual/link-only workflow unless written permission or a suitable official feed is obtained.
