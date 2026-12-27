"""The Pacific Northwest's maps: Rainier, Baker, Glacier Peak and Hood, from their real heights.

    python scripts/peaks.py heights FOLDER    pack FOLDER/{rainier,baker,glacier,hood}.tif (heights in metres)
    python scripts/peaks.py                   draw the maps into art/pacific-northwest/

The heights come from the US Geological Survey's 3D Elevation Program, which is in the public domain
(elevation.nationalmap.gov, 3DEPElevation, exportImage as a 32-bit tiff). They are kept, smaller, in
art/pacific-northwest/heights.npz. Contour lines, ink and paper are drawn here, so nothing is invented.
Then: npm run theme:art -- pacific-northwest art/pacific-northwest
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

HERE = Path(__file__).resolve().parents[1] / "art" / "pacific-northwest"
PEAKS = {"rainier": ("RAINIER", "14,411"), "baker": ("BAKER", "10,781"), "glacier": ("GLACIER PEAK", "10,541"), "hood": ("HOOD", "11,249")}
SUITS = {"rainier": "S", "baker": "H", "glacier": "D", "hood": "C"}
PAPER, INK, RED = np.array([245, 242, 233.0]), np.array([24, 27, 30.0]), np.array([176, 56, 34.0])
FEET = 3.28084


def pack(folder):
    out = {}
    for name in PEAKS:
        a = np.array(Image.open(Path(folder) / f"{name}.tif"), float)
        small = ndimage.zoom(ndimage.gaussian_filter(a, 1.0), 0.5, order=1)
        out[name] = np.round(small).astype(np.int16)
    np.savez_compressed(HERE / "heights.npz", **out)


def noise(shape, cells, seed):
    """Soft cloudy noise from 0 to 1: `cells` blobs across."""
    rng, total = np.random.default_rng(seed), np.zeros(shape)
    for n, weight in cells:
        grid = rng.random((max(2, round(n * shape[0] / shape[1])) + 3, n + 3))
        big = ndimage.zoom(grid, (shape[0] / (grid.shape[0] - 3) , shape[1] / n), order=3)
        total += big[:shape[0], :shape[1]] * weight
    low, high = np.percentile(total, (1, 99))
    return ((total - low) / (high - low)).clip(0, 1)


def grain(shape, seed=5):
    rng = np.random.default_rng(seed)
    return ndimage.gaussian_filter(rng.standard_normal(shape), 1.1) * 2.2 + ndimage.gaussian_filter(rng.standard_normal(shape), 3) * 3


def lines(land, step, width):
    """How much of each pixel a contour line covers: heights in feet, a line every `step`."""
    slope = np.hypot(*np.gradient(land)) + 1e-6
    away = np.abs((land / step + 0.5) % 1 - 0.5) * step / slope
    # Where lines would touch they are thinned out, as a mapmaker would.
    room = (step / slope / (width * 2.2)).clip(0, 1)
    return (width / 2 + 0.5 - away).clip(0, 1) * room


def contours(land, step, thin, thick):
    return np.maximum(lines(land, step, thin) * 0.72, lines(land, step * 5, thick))


def view(land, size, across, summit=(0.5, 0.5)):
    """The land round the summit: `across` of the file's width, with the summit at this place in the picture."""
    w, h = size
    top = np.unravel_index(np.argmax(ndimage.gaussian_filter(land, 1)), land.shape)
    span = land.shape[1] * across
    ys = top[0] + (np.arange(h) / h - summit[1]) * span * h / w
    xs = top[1] + (np.arange(w) / w - summit[0]) * span
    grid = np.meshgrid(ys, xs, indexing="ij")
    return ndimage.gaussian_filter(ndimage.map_coordinates(land, grid, order=3, mode="nearest"), 1.4)


def lit(land, soft):
    """Light from the upper left, from -1 (shade) to 1."""
    smooth = ndimage.gaussian_filter(land, soft)
    dy, dx = np.gradient(smooth)
    k = 1.6 / np.percentile(np.hypot(dx, dy), 90)
    dx, dy = dx * k, dy * k
    return (dx * 0.6 + dy * 0.6 + 0.52) / np.sqrt(dx ** 2 + dy ** 2 + 1) - 0.52


def mix(under, colour, how):
    return under + (colour - under) * how[..., None]


def save(a, name):
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(HERE / f"{name}.jpg", quality=93)
    print(name)


def summit_mark(d, x, y, r, colour=tuple(int(c) for c in RED)):
    d.polygon([(x, y - r), (x + r * 0.95, y + r * 0.7), (x - r * 0.95, y + r * 0.7)], fill=colour)


def king(name, land):
    size = (900, 1260)
    at = (0.52, 0.56)
    a = view(land, size, 0.72, at)
    wash = noise(a.shape[:2], ((3, 0.6), (8, 0.3), (24, 0.12)), 3)
    page = np.repeat((PAPER + 0)[None, None], size[1], 0).repeat(size[0], 1) + grain(a.shape)[..., None]
    shade = (-lit(a, 5)).clip(0, 1)
    low = 1 - ((a - np.percentile(a, 8)) / (np.percentile(a, 72) - np.percentile(a, 8))).clip(0, 1)
    # Ink pools in the valleys and on the slopes away from the light, and dries unevenly.
    ink = shade * 0.72 + low * 0.30 * (0.45 + wash * 0.8)
    # The rank sits on bare paper, and the sheet's foot is left for the name.
    ys, xs = np.mgrid[0:size[1], 0:size[0]] / np.array(size[::-1])[:, None, None]
    edge = 0.5 + 0.5 * np.tanh((0.93 - np.hypot((xs - 0.5) * 1.16, (ys - 0.49) * 1.02) * 1.62 + (wash - 0.5) * 0.34) * 9)
    foot = ((0.93 - ys) * 22).clip(0, 1)
    page = mix(page, INK, (ink * edge * foot).clip(0, 0.86))
    page = mix(page, INK, contours(a, 300, 2.2, 4.6) * 0.95 * (0.10 + 0.90 * edge) * foot)
    im = Image.fromarray(page.clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    summit_mark(d, at[0] * size[0], at[1] * size[1], 34)
    title, feet = PEAKS[name]
    fonts = "C:/Windows/Fonts/"
    big = ImageFont.truetype(fonts + "GILB____.TTF" if (Path(fonts) / "GILB____.TTF").exists() else fonts + "georgiab.ttf", 58)
    ink = tuple(int(c) for c in INK)
    text = "  ".join(" ".join(word) for word in title.split())
    d.text((size[0] / 2, size[1] - 76), text, font=big, fill=ink, anchor="mm")
    d.text((size[0] / 2, size[1] - 32), f"{feet} ft", font=ImageFont.truetype(fonts + "georgia.ttf", 32), fill=ink, anchor="mm")
    save(np.array(im, float), f"face-K{SUITS[name]}")


def table(land):
    a = view(land, (1400, 1400), 0.88, (0.52, 0.48))
    wash = noise(a.shape, ((2, 0.6), (5, 0.4), (13, 0.15)), 11)
    page = np.ones((*a.shape, 3)) * (PAPER - np.array([10, 9, 8])) + grain(a.shape)[..., None] * 0.8
    page = mix(page, np.array([120, 132, 136.0]), wash * 0.15 + (-lit(a, 7)).clip(0, 1) * 0.13)
    page = mix(page, np.array([60, 68, 72.0]), contours(a, 400, 1.3, 2.2) * 0.17)
    save(page, "table")


def back(land):
    size = (900, 1260)
    a = view(land, size, 0.62, (0.5, 0.27))
    half = np.maximum(a, a[::-1, ::-1])  # the same turned upside down
    a = ndimage.gaussian_filter(half, 3)
    wash = noise(a.shape, ((3, 0.6), (9, 0.35)), 21)
    wash = (wash + wash[::-1, ::-1]) / 2
    page = np.ones((*a.shape, 3)) * INK + grain(a.shape)[..., None] * 0.6
    page = mix(page, np.array([92, 104, 110.0]), (wash - 0.3).clip(0, 1) * 0.55)
    page = mix(page, PAPER, contours(a, 500, 2.6, 5.4) * 0.95)
    im = Image.fromarray(page.clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    top = (0.5 * size[0], 0.27 * size[1])
    summit_mark(d, *top, 40)
    x, y, r = size[0] - top[0], size[1] - top[1], 40
    d.polygon([(x, y + r), (x + r * 0.95, y - r * 0.7), (x - r * 0.95, y - r * 0.7)], fill=tuple(int(c) for c in RED))
    save(np.array(im, float), "card-back")


if __name__ == "__main__":
    if sys.argv[1:2] == ["heights"]:
        pack(sys.argv[2])
    land = {name: a.astype(float) * FEET for name, a in np.load(HERE / "heights.npz").items()}
    for name in PEAKS:
        king(name, land[name])
    table(land["rainier"])
    back(land["rainier"])
