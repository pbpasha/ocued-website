# ORIE conference source live-validation review

**Review date:** 2026-12-14  
**Environment:** OcuEd-Staging (read-only review; no source was enabled or scanned)  
**Purpose:** Verify that the eight preloaded conference-source identities and configured landing pages correspond to the named organisations.

## Result

All eight configured source identities have a matching official-looking organisation or calendar page discoverable on the public web. This is an identity/landing-page review only. It is **not** a robots.txt, terms-of-use, permission-to-crawl, or scanner-compatibility approval.

| Code | Source | Configured landing page | Public identity evidence | Status |
|---|---|---|---|---|
| AIOS | All India Ophthalmological Society | https://aios.org/aios-events1.php | [AIOS meetings calendar](https://aios.org/aios-events1.php); [AIOS main site](https://www.aios.org/) | Identity supported; policy review pending |
| KOS | Karnataka Ophthalmic Society | https://kosonline.org/conferences/ | [KOS conferences](https://kosonline.org/conferences/); [KOS main site](https://kosonline.org/) | Identity supported; policy review pending |
| TNOA | Tamil Nadu Ophthalmic Association | https://tnoa.info/upcoming-events/ | [TNOA upcoming events](https://tnoa.info/upcoming-events/) | Identity supported; policy review pending |
| VRSI | Vitreo Retinal Society of India | https://vrsi.in/ | [VRSI official site](https://vrsi.in/) | Identity supported; policy review pending |
| YOSI | Young Ophthalmologists' Society of India | https://yosi.in/events.html | [YOSI events calendar](https://yosi.in/events.html); [YOSI main site](https://yosi.in/) | Identity supported; policy review pending |
| AAO | American Academy of Ophthalmology | https://www.aao.org/meetings | [AAO meetings](https://www.aao.org/meetings) | Identity supported; policy review pending |
| APAO | Asia-Pacific Academy of Ophthalmology | https://apaophth.org/congress/calendar/ | [APAO meeting calendar](https://apaophth.org/congress/calendar/); [APAO congresses](https://apaophth.org/congress/) | Identity supported; policy review pending |
| PAAO | Pan-American Association of Ophthalmology | https://paao.org/events-calendar/ | [PAAO events calendar](https://paao.org/events-calendar/); [PAAO event list](https://paao.org/event-list/) | Identity supported; policy review pending |

## Required before enabling any source

1. An authorised OcuEd administrator must inspect the source's current `robots.txt` response and record the exact review evidence.
2. The administrator must review the site's applicable terms / acceptable-use policy and record whether the proposed access method is permitted.
3. The administrator must attest that the URL is an official source and record the supporting official page.
4. Only after those reviews are recorded should the source be enabled and tested through the guarded scanner in staging.
5. Review scanner output manually. Do not auto-publish discovered conference records.

## Important limitation

The public search/index evidence available for this review did not expose the live `robots.txt` responses or enough of each site's terms to make a crawl-permission determination. Attempts to open the eight `/robots.txt` URLs through the research browser were inaccessible. Therefore **no robots or terms result is inferred**, and all eight staging rows must remain disabled pending direct operator verification.

No database records, source enablement flags, scan timestamps, Edge Functions, production resources, or scheduled jobs were changed by this review.
