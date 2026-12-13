# OcuEd — Brand guide

Status: colours and usage **approved**. Logo files **awaited** (prepared separately); the website still shows the
old text symbol until the generated assets and review sheet are approved. The animated opening intro is a separate
future task.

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

## Logo assets

The approved artwork is never redrawn, traced or recoloured. `tools/brand/build_assets.mjs` only scales and
converts the masters, and places the unchanged icon on a navy square where iOS and Android require a solid
background.

| Master (in `assets/brand/source/`) | Generated | Used for |
|---|---|---|
| `horizontal.svg` | `assets/brand/ocued-logo-horizontal.svg`, `.png`, `@2x.png` | Website header (light background) |
| `horizontal-reversed.svg` | `assets/brand/ocued-logo-horizontal-reversed.*` | Sidebar and footer (navy) |
| `primary.svg` | `assets/brand/ocued-logo-primary.svg`, `.png` (3000 px), `.pdf` (vector) | Certificates, presentations |
| `primary-reversed.svg` | `assets/brand/ocued-logo-primary-reversed.*` | The same on dark backgrounds |
| `icon.svg` | `assets/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.svg`, `/favicon.ico`, `/site.webmanifest` | App/PWA icon, browser tab |

Masters: SVG with text converted to outlines and no external references (preferred), or transparent PNG of at least
2000 px. Build: `node tools/brand/build_assets.mjs assets/brand/source` → review `assets/brand/_preview.html`.

## Next steps (each needs approval)

1. Receive the masters → generate assets → send the review sheet and phone previews.
2. After approval: wire the logos, icons and manifest into `index.html`, apply the colours above (Option A), re-run
   all tests. Homepage layout, sign-in and dashboard behaviour stay unchanged.
