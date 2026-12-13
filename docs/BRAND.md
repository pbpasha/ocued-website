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

### Known issues in the v1.0 artwork (to fix at the source, not in code)

1. Horizontal logos: the bottom of the tagline ("Learn. Research. Connect. Advance.") is clipped by the crop.
2. Primary logos: the tagline is cut off on the left ("rn. Research…"), and the vertical divider from the
   horizontal layout remains to the left of "OcuEd".
3. Reversed logos: the tagline and the darker part of "Ed" are dark teal on navy and hard to read.
4. Maskable and iPhone icons: the navy cap and book outline almost disappear on the navy background.
5. At header size (44–52 px) the descriptor and tagline inside the logo are too small to read; the page text
   carries them, so nothing is lost.

## Opening intro

2 seconds: the horizontal logo scales in on white and fades out. Plays once per browser session on the first page
load only (`sessionStorage` key `ocuedIntroSeen`), never during navigation inside the site or on reload, and never
when the device asks for reduced motion. A tap or key press skips it. Login, links and data loading continue
underneath.

## Next steps

1. Replace the v1.0 PNGs with corrected or vector artwork when available (issues above); file names stay the same.
