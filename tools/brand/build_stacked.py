#!/usr/bin/env python3
"""Build the stacked homepage logo (symbol above wordmark, tagline below) from the approved files.

    python3 -I tools/brand/build_stacked.py

Inputs (made by build_from_reference.py from the approved reference, never edited here):
  assets/brand/ocued-symbol.png            eye, book and cap
  assets/brand/ocued-logo-horizontal.png   wordmark, descriptor and tagline
Output:
  assets/brand/ocued-logo-stacked-web.png  homepage logo: the approved homepage layout (504x345)

Nothing is redrawn or recoloured: the three parts are cut from the approved pixels, scaled down
(never up) and placed one above the other, centred, on a transparent canvas.
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BRAND = os.path.join(ROOT, 'assets/brand')
TEXT_SCALE = 0.75   # wordmark and tagline relative to the symbol, as in the approved homepage design
GAP, PAD = 10, 8

logo = Image.open(os.path.join(BRAND, 'ocued-logo-horizontal.png')).convert('RGBA')
symbol = Image.open(os.path.join(BRAND, 'ocued-symbol.png')).convert('RGBA')
ink = np.asarray(logo)[..., 3] > 40


def trim(img):
    return img.crop(img.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox())


# The divider: the leftmost column with an unbroken ink run over 45% of the height.
def longest_run(col):
    best = run = 0
    for v in col:
        run = run + 1 if v else 0
        best = max(best, run)
    return best


div_x = next(x for x in range(ink.shape[1]) if longest_run(ink[:, x]) > 0.45 * ink.shape[0])
# The tagline row starts below the first fully empty row under the wordmark.
rows = ink.any(axis=1)
gap_y = next(y for y in range(ink.shape[0] // 2, ink.shape[0]) if not rows[y])
wordmark = trim(logo.crop((div_x + 6, 0, logo.width, gap_y)))
tagline = trim(logo.crop((0, gap_y, logo.width, logo.height)))
symbol = trim(symbol)


def scaled(img, f):
    return img.resize((round(img.width * f), round(img.height * f)), Image.LANCZOS)


parts = [symbol, scaled(wordmark, TEXT_SCALE), scaled(tagline, TEXT_SCALE)]
W = max(p.width for p in parts) + 2 * PAD
H = sum(p.height for p in parts) + GAP * (len(parts) - 1) + 2 * PAD
out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
y = PAD
for p in parts:
    out.alpha_composite(p, ((W - p.width) // 2, y))
    y += p.height + GAP
# Same web treatment as the other *-web.png files (build_from_reference.py): 256-colour palette, no dithering.
out.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(
    os.path.join(BRAND, 'ocued-logo-stacked-web.png'), optimize=True)
print('divider x', div_x, 'tagline row from y', gap_y, 'stacked size', out.size)
