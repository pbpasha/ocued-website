# OcuEd — Brand guide

Status: colours, usage and **OcuEd Brand Assets v1.0** (PNG package) **integrated** on the PR #2 branch, not
yet published. Brand: OcuEd · Descriptor: OCULAR EDUCATION & RESEARCH · Tagline: Learn. Research. Connect. Advance.

## Colours (approved, unchanged)

| Name | Hex | Role |
|---|---|---|
| Navy | `#0B2D4D` | Primary identity: logo, headings, sidebar, footer, dark buttons, browser/app theme colour |
| Teal | `#00A79D` | Buttons and highlights |
| Blue | `#08A0E9` | Secondary accents |

## Accessibility rules (decision: Option A)

- **Teal buttons use navy text** (`#0B2D4D` on `#00A79D` = 4.69 : 1, passes WCAG AA). Never white text on teal
  (2.99 : 1) or on blue (2.91 : 1).
- Teal and blue are for fills, icons, borders, underlines and accents. Do not use them for body text or links on
  white (below 3 : 1).
- Teal or blue on navy is fine (4.7–4.8 : 1).
- Navy on white or the page background: 13–14 : 1.
- Error, warning and success message colours are separate and stay as they are.

## Logo assets (v1.0 package, PNG)

Supplied files are used unchanged. The only derived files are `*-web.png`: the horizontal logos scaled to 168 px
high and reduced to a 256-colour palette (about 22 KB each instead of 600–800 KB) for the page header, sidebar,
footer and opening intro. Nothing was redrawn or recoloured.

| File | Used for |
|---|---|
| `assets/brand/ocued-logo-horizontal.png` (2005×589) | Master, light backgrounds |
| `assets/brand/ocued-logo-horizontal-web.png` (572×168, derived) | Homepage header, opening intro |
| `assets/brand/ocued-logo-horizontal-reversed.png` (2005×589) | Master, dark backgrounds |
| `assets/brand/ocued-logo-horizontal-reversed-web.png` (572×168, derived) | Dashboard sidebar, homepage footer |
| `assets/brand/ocued-logo-primary.png`, `-reversed.png` (1312×1168) | Certificates, presentations (not used on the site) |
| `assets/icons/icon-master.png` (658×658) | Square icon master |
| `assets/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | App / home-screen icons (`site.webmanifest`) |
| `favicon.ico` (16, 32, 48 px) | Browser tab |

**Source note (from the package):** these are raster PNGs cropped and scaled from the approved artwork, not
editable vector masters. Obtain a clean vector SVG before print-critical use. When vector masters arrive,
`node tools/brand/build_assets.mjs <folder>` regenerates every size from them.

### Corrections applied (2026-12-13, approved visual review)

- **Divider** (horizontal and reversed masters): the tapered, uneven stroke was replaced by one continuous straight
  line at the same position (x≈697.5, y 100–475 on the 2005×589 master), colour (sampled) and typical thickness
  (8 px). Nothing else in the artwork was touched.
- **Reversed tagline**: recoloured from dark teal `#057270` (2.44 : 1 on navy, unreadable) to brand teal `#00A79D`
  (4.69 : 1). Letter shapes unchanged.
- **Standalone light symbol** `assets/brand/ocued-symbol-reversed.png` (+ `-web.png`): extracted unchanged from the
  reversed logo (left of the divider, above the tagline). Used in the student dashboard hero.
- **iPhone and Android maskable icons** rebuilt from that light symbol on navy (the navy cap and book of the dark
  symbol disappeared on navy). Favicon and `icon-192/512` unchanged (dark symbol, transparent).

### Remaining artwork issues (need the uncropped original artwork)

1. The tagline's letters are cut off at the bottom (about 5 px of a ~44 px cap height on the master) in every
   supplied file. The missing pixels cannot be restored without redrawing the lettering.
2. Primary (stacked) logos: tagline cut on the left ("rn. Research…") and a stray divider fragment. Not used on the
   website; not corrected.
3. At sidebar/header size (44–61 px high) the descriptor and tagline are 4–6 px tall: present and complete in the
   artwork, but too small to read at that size.
4. The reversed symbol's pupil highlight is navy rather than white (as supplied).

## Opening intro

2 seconds: the horizontal logo scales in on white and fades out. Plays once per browser session on the first page
load only (`sessionStorage` key `ocuedIntroSeen`), never during navigation inside the site or on reload, and never
when the device asks for reduced motion. A tap or key press skips it. Login, links and data loading continue
underneath.

## Next steps

1. Replace the v1.0 PNGs with corrected or vector artwork when available (issues above); file names stay the same.
