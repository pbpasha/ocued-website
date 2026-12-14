# ORIE Conference Source Registry

**Status:** candidate inventory only. All rows are seeded disabled, unattested and policy-unreviewed. This document records discovery of candidate pages; it does not authorise crawling.

## Candidate sources

| Code | Organisation | Official candidate page | Coverage | Notes |
|---|---|---|---|---|
| AIOS | All India Ophthalmological Society | https://aios.org/aios-events1.php | India, national and state meetings | AIOS calendar includes national and affiliated/state-society events. |
| KOS | Karnataka Ophthalmic Society | https://kosonline.org/conferences/ | Karnataka | Dedicated conferences page. |
| TNOA | Tamil Nadu Ophthalmic Association | https://tnoa.info/upcoming-events/ | Tamil Nadu | Terms page states personal-use conditions; automated retrieval requires explicit review before enabling. |
| VRSI | Vitreo Retina Society - India | https://vrsi.in/ | India, retina subspecialty | Official society site; a stable public event URL still needs to be selected. |
| YOSI | Young Ophthalmologists' Society of India | https://yosi.in/events.html | India, young ophthalmologists | Calendar also lists partner-society events; each event must be checked against its actual organiser. |
| AAO | American Academy of Ophthalmology | https://www.aao.org/meetings | International | Official academy meetings page. |
| APAO | Asia-Pacific Academy of Ophthalmology | https://apaophth.org/congress/calendar/ | Asia-Pacific / international | Official meeting calendar. |
| PAAO | Pan-American Association of Ophthalmology | https://paao.org/events-calendar/ | Americas / international | Official events calendar. |

## Verification performed

The organisation identity and candidate page were checked against each organisation's own public website. This is a discovery-level check only; it is **not** the source attestation required by ORIE.

Useful official identity / event pages:
- AIOS: https://www.aios.org/ and https://aios.org/aios-events1.php
- KOS: https://kosonline.org/ and https://kosonline.org/conferences/
- TNOA: https://tnoa.info/ and https://tnoa.info/terms-and-conditions/
- VRSI: https://vrsi.in/
- YOSI: https://yosi.in/ and https://yosi.in/events.html
- AAO: https://www.aao.org/meetings
- APAO: https://apaophth.org/congress/calendar/
- PAAO: https://paao.org/events-calendar/

## Required onboarding before a source can be enabled

1. An administrator opens the organisation's own site and confirms the canonical domain and event page.
2. The administrator reviews the current `robots.txt` for every host and records whether the configured scan paths are allowed.
3. The administrator reviews the site's terms of use and records whether the proposed retrieval and use of event facts is permitted. If unclear or restrictive, leave the source disabled and use manual entry.
4. The administrator records an official-source attestation with evidence.
5. Only after both policy reviews allow access may the administrator enable the source.
6. Run a manual scan first. Check the fetched URL, evidence snippets, dates and extracted fields. A scan creates discoveries only; it never verifies, approves or publishes.
7. Verify each event against the actual organiser's official page. Resolve possible duplicates and pending changes before approval and publication.

## Important limitations

- Search-engine visibility or a society-branded page is not proof that automated crawling is permitted.
- The source's presence in this inventory does not mean it is enabled or verified in the database.
- HTML extraction supports schema.org Event data (JSON-LD and microdata) plus admin-configured per-source selectors. Configured rules are limited to 20 field/selector pairs, an allowlisted field set and a small CSS subset (tag, class, id, attribute, tag.class/tag#id); values carry exact page snippets and selector locators. No arbitrary CSS combinators, pseudo-selectors, scripts, regexes or AI extraction are supported. A selector only extracts a value when the element exists and the value passes field validation. RSS/Atom captures item titles and links, then follows linked event pages only when they use an explicitly allowlisted HTTPS host; each page is independently checked against robots.txt, DNS/redirect and fetch limits. A page without supported structured data may produce no discoveries. Do not compensate by guessing or scraping around access controls.
- Manual source and conference entry remain available whenever terms, robots rules or extraction suitability are uncertain.
