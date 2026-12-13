#!/usr/bin/env python3
"""Build every website logo and icon file from the FINAL approved OcuEd reference image.

    python3 -I tools/brand/build_from_reference.py [reference.png]

Default reference: assets/brand/source/ocued-logo-reference.png (the user's approved file, kept unchanged).

Nothing is redrawn. The script only:
  * crops the logo out of the reference canvas and removes the white background
    (colour-to-alpha against the canvas white, so the logo over white looks exactly like the reference);
  * keeps the iris disc exactly as supplied (opaque, white highlight included);
  * for the reversed (dark-background) version, changes the navy parts to white;
    teal, blue and the iris are untouched;
  * crops the symbol (eye, book, cap) from the same logo;
  * scales, and places the symbol on a white square for favicon and app icons.
"""
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
REF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets/brand/source/ocued-logo-reference.png')
BRAND = os.path.join(ROOT, 'assets/brand')
ICONS = os.path.join(ROOT, 'assets/icons')
PAD = 12
WEB_H = 168

src = np.asarray(Image.open(REF).convert('RGB')).astype(float)

# 1. Logo bounding box on the white canvas.
canvas = float(np.median(np.concatenate([src[:20].reshape(-1, 3), src[-20:].reshape(-1, 3)]), axis=0).max())
ink = src.min(axis=2) < 235
ys, xs = np.where(ink)
x0, x1, y0, y1 = xs.min() - PAD, xs.max() + 1 + PAD, ys.min() - PAD, ys.max() + 1 + PAD
crop = src[y0:y1, x0:x1]

# 2. Colour-to-alpha against the canvas white.
alpha = np.clip(((canvas - crop) / canvas).max(axis=2), 0, 1)
alpha[alpha < 0.05] = 0  # canvas noise
safe = np.maximum(alpha, 1e-3)[..., None]
fg = np.clip((crop - (1 - alpha[..., None]) * canvas) / safe, 0, 255)

# 3. Iris disc kept exactly as supplied (detected from the saturated blue of the iris).
blue = (src[..., 2] > 190) & (src[..., 0] < 60) & (src[..., 2] - src[..., 1] > 15)
blue[:, : xs.min() + 60] = False
blue[:, xs.min() + 200:] = False
bys, bxs = np.where(blue)
cx, cy = (bxs.min() + bxs.max()) / 2 - x0, (bys.min() + bys.max()) / 2 - y0
radius = 42.0 * (bxs.max() - bxs.min()) / 75.0  # dark rim edge, measured on the reference
yy, xx = np.mgrid[0:crop.shape[0], 0:crop.shape[1]]
iris = (xx - cx) ** 2 + (yy - cy) ** 2 <= radius ** 2
fg[iris] = crop[iris]
alpha[iris] = 1


def rgba(rgb, a):
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), a * 255]).round().astype(np.uint8), 'RGBA')


light = rgba(fg, alpha)

# 4. Reversed: navy parts (low green channel) become white; teal, blue and the iris unchanged.
w = np.clip((100 - fg[..., 1]) / 40, 0, 1)
# the iris's dark outer rim stays as supplied (recolouring it would draw a white ring)
w[(xx - cx) ** 2 + (yy - cy) ** 2 <= (radius * 1.15) ** 2] = 0
rev_rgb = fg * (1 - w[..., None]) + 255 * w[..., None]
reversed_ = rgba(rev_rgb, alpha)

# 5. Symbol: everything left of the divider and above the tagline row.
a8 = (alpha > 0.5)
cols = a8.sum(axis=0)
# divider = leftmost column (right of the iris) whose longest unbroken ink run is over 45% of the height
def longest_run(col):
    best = run = 0
    for v in col:
        run = run + 1 if v else 0
        best = max(best, run)
    return best


div_x = None
for x in range(int(cx + radius), crop.shape[1]):
    if longest_run(a8[:, x]) > 0.45 * crop.shape[0]:
        div_x = x
        break
if div_x is None:
    sys.exit('divider not found')
rows = a8[:, : div_x - 4].sum(axis=1)
# tagline row: last band of ink rows below a blank gap under the book
row_ink = rows > 0
gap_start = None
for y in range(int(cy + radius), crop.shape[0]):
    if not row_ink[y] and row_ink[y - 1]:
        gap_start = y
        break
sym_box = (0, 0, div_x - 4, gap_start)


def trimmed(img, box):
    part = img.crop(box)
    bb = part.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox()
    part = part.crop(bb)
    out = Image.new('RGBA', (part.width + 2 * PAD, part.height + 2 * PAD), (0, 0, 0, 0))
    out.paste(part, (PAD, PAD))
    return out


sym_light = trimmed(light, sym_box)
sym_rev = trimmed(reversed_, sym_box)


def web(img, h):
    out = img.resize((round(img.width * h / img.height), h), Image.LANCZOS)
    return out.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)


os.makedirs(BRAND, exist_ok=True)
light.save(os.path.join(BRAND, 'ocued-logo-horizontal.png'), optimize=True)
reversed_.save(os.path.join(BRAND, 'ocued-logo-horizontal-reversed.png'), optimize=True)
web(light, WEB_H).save(os.path.join(BRAND, 'ocued-logo-horizontal-web.png'), optimize=True)
web(reversed_, WEB_H).save(os.path.join(BRAND, 'ocued-logo-horizontal-reversed-web.png'), optimize=True)
sym_light.save(os.path.join(BRAND, 'ocued-symbol.png'), optimize=True)
sym_rev.save(os.path.join(BRAND, 'ocued-symbol-reversed.png'), optimize=True)
web(sym_light, sym_light.height).save(os.path.join(BRAND, 'ocued-symbol-web.png'), optimize=True)
web(sym_rev, sym_rev.height).save(os.path.join(BRAND, 'ocued-symbol-reversed-web.png'), optimize=True)


def tile(size, fraction):
    base = Image.new('RGBA', (size, size), (255, 255, 255, 255))
    s = sym_light
    scale = fraction * size / max(s.width, s.height)
    im = s.resize((max(1, round(s.width * scale)), max(1, round(s.height * scale))), Image.LANCZOS)
    base.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return base.convert('RGB')


os.makedirs(ICONS, exist_ok=True)
tile(1024, 0.84).save(os.path.join(ICONS, 'icon-master.png'), optimize=True)
tile(192, 0.84).save(os.path.join(ICONS, 'icon-192.png'), optimize=True)
tile(512, 0.84).save(os.path.join(ICONS, 'icon-512.png'), optimize=True)
tile(512, 0.66).save(os.path.join(ICONS, 'icon-maskable-512.png'), optimize=True)
tile(180, 0.80).save(os.path.join(ICONS, 'apple-touch-icon.png'), optimize=True)
fav = tile(256, 0.94)
fav.save(os.path.join(ROOT, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)])

print('reference', REF, 'canvas white', canvas)
print('logo crop', (x0, y0, x1, y1), 'size', light.size)
print('iris centre', (round(cx + x0, 1), round(cy + y0, 1)), 'radius', round(radius, 1))
print('divider x', div_x + x0, 'symbol box', sym_box, 'symbol size', sym_light.size)
print('web logo', web(light, WEB_H).size, 'web symbol', sym_light.size)
