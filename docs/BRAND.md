# OcuEd — Brand guide

Status: colours, usage and the **final approved logo reference** (2026-12-13) **integrated** on the PR #2 branch, not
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

## Logo assets (final approved reference, 2026-12-13)

The **only** approved logo is the reference image kept unchanged at
`assets/brand/source/ocued-logo-reference.png` (879×1789, logo about 700×216 px on a white canvas). All earlier
samples (the v1.0 package logos, the stacked/primary logos and the earlier corrected files) are superseded; the
primary logos were removed from the site files.

Every website file is built from it by `python3 -I tools/brand/build_from_reference.py` (the only brand generator;
the earlier `tools/brand/build_assets.mjs` and the v1.0 package's `README.txt` were retired and remain in git history),
which never redraws:

- **Light logo**: the reference cropped (12 px margin) with the white canvas made transparent. Over white it matches
  the reference to within 12/255 per colour channel (checked by `tests/assets`). Tagline complete; divider is the
  reference's own straight line.
- **Reversed logo** (dark backgrounds): the same pixels and shape; navy parts (cap, outline, book lines, "Ocu",
  descriptor, divider, tagline dashes) shown in white, as in the approved applications sheet. Teal, blue and the iris
  (with its white highlight and dark rim) are unchanged.
- **Symbols** (`ocued-symbol.png`, `ocued-symbol-reversed.png`): the eye, book and cap cut from the logos (left of
  the divider, above the tagline).
- **Icons**: the light symbol on white (`favicon.ico` 16/32/48, `icon-192`, `icon-512`, maskable 512 with the symbol
  inside the safe zone, `apple-touch-icon` 180, `icon-master` 1024).

| File | Used for |
|---|---|
| `assets/brand/ocued-logo-horizontal.png` (726×241) | Master, light backgrounds |
| `assets/brand/ocued-logo-horizontal-web.png` (506×168) | Homepage header (60 px high, 48 px on phones), opening intro |
| `assets/brand/ocued-logo-horizontal-reversed.png` (726×241) | Master, dark backgrounds |
| `assets/brand/ocued-logo-horizontal-reversed-web.png` (506×168) | Admin and student sidebar, homepage footer |
| `assets/brand/ocued-symbol.png`, `-web.png` (261×215) | Symbol, light backgrounds; icon source |
| `assets/brand/ocued-symbol-reversed.png`, `-web.png` (261×215) | Student dashboard hero |
| `assets/icons/*`, `favicon.ico` | Browser tab, home-screen / app icons (`site.webmanifest`) |

### Limits of the reference

1. Resolution: the logo is about 700 px wide. Sharp on screens at the sizes used; `icon-512`/`icon-master` are
   enlarged about 1.7–3× and slightly soft. For print, certificates or large icons, a higher-resolution or vector
   export of this same design is needed; rerun the script with it and every file updates.
2. At sidebar/header size the descriptor and tagline are about 6–8 px tall: complete, but small to read.
3. No approved stacked (primary) layout exists in the final reference, so none is shipped.

## Opening intro

2 seconds: the horizontal logo scales in on white and fades out. Plays once per browser session on the first page
load only (`sessionStorage` key `ocuedIntroSeen`), never during navigation inside the site or on reload, and never
when the device asks for reduced motion. A tap or key press skips it. Login, links and data loading continue
underneath.

## Next steps

1. When a higher-resolution or vector export of the final logo exists, save it as the reference and rerun
   `python3 -I tools/brand/build_from_reference.py`; file names stay the same.
