"""Makes the finished picture of a board: painted here, then cut, drilled and lit in Blender.

    python scripts/board.py <id> ... [--quick]

Reads data/boards/<id>.json (the shape) and art/boards/ (wood, stone and carvings), and writes
public/themes/boards/<id>.webp. The holes come from the same numbers the game uses, so the pegs
always fit. How each board looks is a function of its own below. Free: Blender runs on this computer.
Needs Blender 5 (or its path in BLENDER), Pillow and numpy.
"""

import json
import math
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
S = 8  # dots painted for each unit of the board
OUT = 3  # dots in the finished picture for each unit


# ---------------------------------------------------------------- the painting

def paint(board, look, folder):
    import numpy as np
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    art = ROOT / "art" / "boards"
    size = (board["w"] * S, board["h"] * S)
    up = lambda pts: [(x * S, y * S) for x, y in pts]

    class Sheet:
        """The surface: its colour, and how rough, how metallic, how high and how bright it is."""

        def __init__(self, base, rough):
            self.colour = base.convert("RGB").resize(size)
            self.rough, self.metal, self.high, self.glow = (Image.new("L", size, v) for v in (rough, 0, 128, 0))

        def lay(self, mask, colour=None, rough=None, metal=None, high=None, glow=None):
            if colour is not None:
                self.colour.paste(colour if isinstance(colour, Image.Image) else Image.new("RGB", size, colour), (0, 0), mask)
            for sheet, value in ((self.rough, rough), (self.metal, metal), (self.high, high), (self.glow, glow)):
                if value is not None:
                    sheet.paste(value, (0, 0, *size), mask)

    def blank():
        m = Image.new("L", size, 0)
        return m, ImageDraw.Draw(m)

    def line(pts, wide, ends=True):
        m, d = blank()
        # Points closer together than this leave scratches where the wide line bends.
        kept = [pts[0]]
        for q in pts[1:-1]:
            if math.dist(q, kept[-1]) >= 2.5:
                kept.append(q)
        p = up(kept + [pts[-1]])
        d.line(p, fill=255, width=max(1, round(wide * S)), joint="curve")
        if ends:
            for x, y in (p[0], p[-1]):
                r = wide * S / 2
                d.ellipse((x - r, y - r, x + r, y + r), fill=255)
        return m

    def poly(pts):
        m, d = blank()
        d.polygon(up(pts), fill=255)
        return m

    def picture(name, box=size, turn=False):
        p = Image.open(name if os.path.isabs(str(name)) else art / f"{name}.jpg").convert("RGB")
        if turn:
            p = p.transpose(Image.Transpose.ROTATE_90)
        k = max(box[0] / p.width, box[1] / p.height)
        p = p.resize((math.ceil(p.width * k), math.ceil(p.height * k)), Image.LANCZOS)
        x, y = (p.width - box[0]) // 2, (p.height - box[1]) // 2
        return p.crop((x, y, x + box[0], y + box[1]))

    def tone(p, gain, tint=(1, 1, 1), gamma=1.0):
        a = (np.asarray(p, float) / 255) ** gamma * gain * np.array(tint)
        return Image.fromarray((a.clip(0, 1) * 255).astype("uint8"))

    def edge_dark(mask, wide, strength):
        """How near the edge of a shape each place is, from 0 inside to `strength` at the edge."""
        soft = np.asarray(mask.filter(ImageFilter.GaussianBlur(wide * S)), float) / 255
        return ((1 - soft) * 2).clip(0, 1) * strength

    def scorch(sheet, amount, colour):
        a = np.asarray(sheet.colour, float)
        k = amount[..., None]
        sheet.colour = Image.fromarray((a * (1 - k) + np.array(colour, float) * k).clip(0, 255).astype("uint8"))

    def suit(kind, x, y, r):
        """A suit's shape, r units from its middle to its top."""
        m, d = blank()
        P = lambda *q: [((x + a * r) * S, (y + b * r) * S) for a, b in q]
        def ball(cx, cy, cr):
            d.ellipse(((x + (cx - cr) * r) * S, (y + (cy - cr) * r) * S, (x + (cx + cr) * r) * S, (y + (cy + cr) * r) * S), fill=255)
        stem = P((0, 0.1), (0.32, 1), (-0.32, 1))
        if kind == "D":
            d.polygon(P((0, -1), (0.72, 0), (0, 1), (-0.72, 0)), fill=255)
        if kind == "C":
            for q in ((0, -0.5, 0.45), (-0.5, 0.18, 0.45), (0.5, 0.18, 0.45)):
                ball(*q)
            d.polygon(stem, fill=255)
        if kind in "HS":
            v = 1 if kind == "H" else -1
            pts = []
            for i in range(200):
                t = i / 200 * 2 * math.pi
                pts.append((16 * math.sin(t) ** 3 / 17.5, -v * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 17.5 + (-0.1 if v > 0 else -0.12)))
            d.polygon(P(*pts), fill=255)
            if kind == "S":
                d.polygon(stem, fill=255)
        return m

    whole = poly(board["rings"][0])
    track = board["track"]
    street = 2 * (board["lane"] + board["hole"])
    kit = dict(locals())
    sheet, extra = LOOKS[look](kit)
    for name in ("colour", "rough", "metal", "high", "glow"):
        im = getattr(sheet, name)
        if name == "high":
            im = im.filter(ImageFilter.GaussianBlur(1.6))
        im.save(folder / f"{name}.png")
    return extra


def rings_of(k, wide=0.55):
    """A fine ring round every fifth hole, so a score can be read without counting."""
    m, d = k["blank"]()
    for row in k["board"]["holes"]:
        for n, (x, y) in enumerate(row[2:], 1):
            if n % 5 == 0:
                r = (k["board"]["hole"] + 0.75 + wide) * S
                d.ellipse((x * S - r, y * S - r, x * S + r, y * S + r), fill=255)
    return m


def last_ring(k, sheet, colour, metal):
    """A ring round the last hole, for boards where it stands on something dark."""
    m, d = k["blank"]()
    x, y = k["board"]["finish"]
    r = (k["board"]["hole"] * 1.45 + 1.7) * S
    d.ellipse((x * S - r, y * S - r, x * S + r, y * S + r), fill=255)
    sheet.lay(m, colour, 75, metal, 138)


def walnut(k):
    """The classic: oiled walnut, maple lines either side of the track, the four suits let into the wood."""
    s = k["Sheet"](k["tone"](k["picture"]("walnut"), 1.45, (1.08, 0.98, 0.86)), 95)
    maple = k["tone"](k["picture"]("oak"), 1.25, (1.0, 1.02, 1.12), 0.72)
    cherry = k["tone"](k["picture"]("oak"), 1.0, (1.0, 0.42, 0.24))
    wide = k["street"]
    outer, inner = k["line"](k["track"], wide + 5.6), k["line"](k["track"], wide + 3.6)
    s.lay(outer, maple, 85, high=136)
    s.lay(inner, k["tone"](k["picture"]("walnut"), 0.95, (1.08, 0.95, 0.82)), 95, high=122)
    for kind, x, y in (("S", 67, 142), ("H", 67, 228), ("C", 117, 121), ("D", 117, 214)):
        s.lay(k["suit"](kind, x, y, 9.5), cherry if kind in "HD" else maple, 80, high=138)
    s.lay(rings_of(k), maple, 85)
    for a, b in k["board"]["lines"]:
        s.lay(k["line"]([a, b], 1.1, False), maple, 85, high=136)
    k["scorch"](s, k["edge_dark"](k["whole"], 5, 0.45), (28, 14, 6))
    return s, {"thick": 14}


def oak(k):
    """A stave from a whiskey barrel: charred edges, iron bands, and the club's mark burned in."""
    Image, ImageFilter, np = k["Image"], k["ImageFilter"], k["np"]
    s = k["Sheet"](k["tone"](k["picture"]("oak"), 0.92, (0.97, 0.86, 0.72), 1.1), 130)
    k["scorch"](s, k["edge_dark"](k["whole"], 7, 0.95), (22, 12, 7))
    burnt = (38, 19, 10)
    wide = k["street"]
    # One burned line each side of the track.
    rim = k["ImageChops"].subtract(k["line"](k["track"], wide + 4.4), k["line"](k["track"], wide + 3.0))
    s.lay(rim, burnt, 200, high=96)
    s.lay(rings_of(k), (240, 190, 100), 90, 60)
    for a, b in k["board"]["lines"]:
        s.lay(k["line"]([a, b], 1.0, False), burnt, 200, high=96)
    side = 52 * S
    mark = Image.open(k["art"] / "brand.jpg").convert("L").resize((side, side), Image.LANCZOS).point(lambda v: 255 - v)
    m = Image.new("L", k["size"], 0)
    m.paste(mark, (round(92 * S - side / 2), round(92 * S - side / 2)))
    halo = m.filter(ImageFilter.GaussianBlur(10)).point(lambda v: int(v * 0.4))
    s.lay(halo, (92, 48, 22))
    s.lay(m, burnt, 215, high=84)
    return s, {"thick": 14, "bands": [[5, 26], [348, 369]]}


def stone(k):
    """Black stone, stepped like a 1920s tower, gold let into it, and a cat carved in the middle."""
    Image, ImageDraw, np = k["Image"], k["ImageDraw"], k["np"]
    base = ROOT / "art" / "deco-stone-cats" / "board-art.jpg"
    s = k["Sheet"](k["tone"](k["picture"](base, turn=True), 1.35, (1.0, 1.02, 1.04)), 120)
    gold = (232, 178, 74)
    wide = k["street"]
    # Two gold lines follow the window; the outside edge has one.
    def frame(ring, off, w):
        xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        x0, y0, x1, y1 = min(xs) - off, min(ys) - off, max(xs) + off, max(ys) + off
        return k["line"]([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0), (x1, y0)], w)
    s.lay(frame(k["board"]["rings"][1], 1.7, 1.5), gold, 70, 255, 140)
    steps = [(30, 34), (30, 24), (52, 24), (52, 14), (74, 14), (74, 4), (110, 4), (110, 14), (132, 14), (132, 24), (154, 24), (154, 34)]
    inset = [(5.6, 368.4), (5.6, 36.6), (32.6, 36.6), (32.6, 26.6), (54.6, 26.6), (54.6, 16.6), (76.6, 16.6), (76.6, 6.6)]
    inset = inset + [(184 - x, y) for x, y in reversed(inset)]
    s.lay(k["line"](inset + inset[:2], 1.1), gold, 70, 255, 140)
    # A fan of rays on the crest.
    for i in range(-3, 4):
        a = math.radians(i * 17)
        s.lay(k["line"]([(92 + 7 * math.sin(a), 36.5 - 7 * math.cos(a)), (92 + (24 - abs(i) * 2.2) * math.sin(a), 36.5 - (24 - abs(i) * 2.2) * math.cos(a))], 1.9 - abs(i) * 0.15, False), gold, 70, 255, 140)
    s.lay(k["line"]([(92 + 4 * math.cos(math.radians(t)), 36.5 + 4 * math.sin(math.radians(t))) for t in range(180, 361, 5)], 1.2, False), gold, 70, 255, 140)
    s.lay(rings_of(k), (240, 192, 96), 90, 60)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), gold, 70, 255, 140)
    # The carving: how high each place is, and what it is made of.
    ring = k["board"]["rings"][1]
    x0, y0, x1, y1 = min(p[0] for p in ring), min(p[1] for p in ring), max(p[0] for p in ring), max(p[1] for p in ring)
    relief = Image.open(k["art"] / "cat-relief.jpg").convert("L")
    relief = relief.crop((54, 54, 713, 1320))  # inside its black margin
    q = (y1 - y0) / relief.height
    cut = (x1 - x0) / q
    left = (relief.width - cut) / 2
    crop = lambda im: im.crop((round(left), 0, round(left + cut), relief.height)).resize((round((x1 - x0) * S), round((y1 - y0) * S)), Image.LANCZOS)
    crop(relief).save(k["folder"] / "relief.png")
    a = np.asarray(relief, float) / 255
    lift = ((a - 0.36) / 0.12).clip(0, 1)  # the wall behind is darker than the cat
    skin = Image.fromarray(np.stack([16 + a * 20 + lift * 52, 22 + a * 26 + lift * 66, 26 + a * 28 + lift * 66], -1).clip(0, 255).astype("uint8"))
    metal = Image.new("L", relief.size, 0)
    d = ImageDraw.Draw(metal)
    # Traced on the relief: the collar, and the eyes.
    d.polygon([(240, 441), (233, 462), (236, 481), (210, 508), (208, 543), (201, 553), (221, 592), (213, 607), (250, 634), (242, 657), (286, 671), (282, 698),
               (379, 698), (374, 671), (418, 657), (411, 634), (447, 607), (439, 592), (460, 553), (452, 543), (451, 508), (424, 481), (427, 462), (421, 441),
               (414, 441), (408, 470), (390, 492), (360, 507), (330, 513), (300, 507), (270, 490), (252, 468), (246, 441)], fill=255)
    eye = [(247, 254), (262, 249), (278, 250), (290, 260), (299, 279), (275, 278), (258, 268)]
    d.polygon(eye, fill=255)
    d.polygon([(660 - x, y) for x, y in eye], fill=255)
    skin.paste((236, 184, 82), (0, 0, *skin.size), metal)
    crop(skin).save(k["folder"] / "relief-colour.png")
    crop(metal).save(k["folder"] / "relief-metal.png")
    k["scorch"](s, k["edge_dark"](k["whole"], 4, 0.25), (6, 8, 9))
    return s, {"thick": 16, "relief": [x0, y0, x1, y1], "deep": 9}


def resin(k):
    """Dark glass, with one spiral channel of poured resin that turns from cyan to violet, and a lit core."""
    Image, ImageFilter, np = k["Image"], k["ImageFilter"], k["np"]
    base = ROOT / "art" / "quantum-resonance" / "board-art.jpg"
    s = k["Sheet"](k["tone"](k["picture"](base), 1.1, (0.75, 0.7, 1.0)), 60)
    silver = (150, 190, 215)
    c = k["board"]["w"] / 2
    ys, xs = np.mgrid[0:k["size"][1], 0:k["size"][0]] / S
    far = np.hypot(xs - c, ys - c)
    rng = np.random.default_rng(7)
    # Clouds in the resin: a few sizes of soft noise.
    cloud = np.zeros(far.shape)
    for cells, weight in ((8, 0.5), (18, 0.3), (42, 0.2)):
        n = Image.fromarray((rng.random((cells, cells)) * 255).astype("uint8")).resize(k["size"], Image.BICUBIC)
        cloud += np.asarray(n, float) / 255 * weight
    t = ((far - 18) / 78 + (cloud - 0.5) * 0.9).clip(0, 1)[..., None]
    inner, mid, outer = np.array([190, 70, 235.]), np.array([70, 70, 215.]), np.array([20, 150, 190.])
    hue = np.where(t < 0.5, inner + (mid - inner) * t * 2, mid + (outer - mid) * (t - 0.5) * 2)
    pour = Image.fromarray((hue * (0.32 + cloud[..., None] * 0.75)).clip(0, 255).astype("uint8"))
    path = k["track"] + [k["board"]["finish"]]
    wide = k["street"]
    s.lay(k["line"](path, wide + 5.2), silver, 60, 255, 150)
    s.lay(k["line"](path, wide + 3.4), pour, 40, 0, 108, glow=70)
    m, d = k["blank"]()
    for n in range(240):  # flecks of light in the resin
        p = path[rng.integers(len(path))]
        x, y, r = p[0] + rng.normal(0, 4), p[1] + rng.normal(0, 4), rng.random() ** 3 * 0.5 + 0.1
        d.ellipse(((x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S), fill=200)
    s.lay(k["ImageChops"].multiply(m, k["line"](path, wide + 3)), (225, 245, 255), glow=160)
    s.lay(rings_of(k), (205, 240, 250), 60, 200, glow=60)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), (205, 240, 250), 60, 255, glow=60)
    s.lay(k["line"](k["board"]["rings"][0], 3.4), silver, 55, 255, 145)
    return s, {"thick": 12}


def carve(k, tall, skin, metal, fit=None):
    """Saves a carving for the window of a board: `tall` is how high it is, 0 to 1. `fit` is how much of its width shows."""
    Image, np = k["Image"], k["np"]
    ring = k["board"]["rings"][1]
    x0, y0, x1, y1 = min(p[0] for p in ring), min(p[1] for p in ring), max(p[0] for p in ring), max(p[1] for p in ring)
    h, w = tall.shape
    want = (x1 - x0) / (y1 - y0)
    wide = round(fit or h * want)
    left = (w - wide) // 2
    more = max(0, round(wide / want) - h)
    size = (round((x1 - x0) * S), round((y1 - y0) * S))
    for name, sheet in (("relief", tall * 255), ("relief-colour", skin), ("relief-metal", metal)):
        cut = sheet[:, left:left + wide]
        cut = np.pad(cut, [(more // 2, more - more // 2)] + [(0, 0)] * (cut.ndim - 1), mode="edge")
        Image.fromarray(cut.clip(0, 255).astype("uint8")).resize(size, Image.LANCZOS).save(k["folder"] / f"{name}.png")
    return [x0, y0, x1, y1]


def mask_of(k, size, polygons):
    m = k["Image"].new("L", size, 0)
    for shape in polygons:
        k["ImageDraw"].Draw(m).polygon(shape, fill=255)
    return k["np"].asarray(m.filter(k["ImageFilter"].GaussianBlur(1)), float)[..., None] / 255


def bulldog(k):
    """An oval of red mahogany with a bulldog carved in it, holding his cards close."""
    Image, np = k["Image"], k["np"]
    s = k["Sheet"](k["tone"](k["picture"]("walnut"), 1.35, (1.25, 0.78, 0.62)), 80)
    bone = (240, 226, 192)
    for ring, wide in ((k["board"]["rings"][1], 2.6), (k["board"]["rings"][0], 3.6)):
        s.lay(k["line"](ring + ring[:2], wide), (224, 172, 74), 70, 235, 138)
    s.lay(rings_of(k), bone, 90)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), bone, 90, high=138)
    a = np.asarray(Image.open(k["art"] / "dog-relief.jpg").convert("L"), float) / 255
    # The picture is an oval on black. The table front goes on to the edges, and so does the wall.
    for y in range(953, a.shape[0]):
        a[y][a[y] < 0.3] = np.median(a[y, 330:440]) if y < 1330 else np.median(a[1320, 330:440])
    a = np.maximum(a, 0.2)
    size = (a.shape[1], a.shape[0])
    grain = np.asarray(k["tone"](k["picture"]("walnut", size), 1.0), float) / 255
    lift = ((a - 0.34) / 0.14).clip(0, 1)[..., None]
    grained = lambda colour: (0.5 + grain * 1.6) * np.array(colour, float) * (0.7 + 0.5 * a[..., None])
    skin = grained((52, 26, 16)) * (1 - lift) + grained((176, 112, 62)) * lift
    # Traced on the carving. He has two arms: one paw holds the cards, one rests on the table.
    lamp = mask_of(k, size, [[(378, 0), (390, 0), (390, 83), (462, 85), (464, 98), (455, 104), (538, 197), (537, 212), (541, 254), (227, 254), (231, 212), (230, 197), (305, 104), (303, 90), (306, 84), (378, 83)]])
    vest = mask_of(k, size, [[(240, 602), (176, 655), (195, 720), (250, 713), (257, 733), (307, 742), (347, 783), (288, 912), (268, 905), (262, 925), (240, 953), (575, 953), (560, 905), (567, 780), (594, 655), (532, 600), (522, 660), (470, 742), (384, 872), (300, 742), (246, 660)]])
    cards = mask_of(k, size, [[(117, 777), (157, 750), (155, 733), (250, 713), (257, 733), (307, 740), (308, 761), (347, 783), (288, 912), (269, 905), (268, 880), (263, 867), (237, 843), (207, 840), (180, 860), (165, 873)]])
    tie = mask_of(k, size, [[(300, 708), (330, 713), (364, 733), (404, 729), (440, 713), (468, 710), (478, 745), (466, 797), (453, 796), (407, 770), (368, 774), (348, 795), (347, 783), (308, 761), (306, 742), (296, 736)]])
    nose = mask_of(k, size, [[(351, 536), (357, 521), (385, 517), (413, 521), (419, 536), (410, 549), (385, 545), (360, 549)]])
    paws = mask_of(k, size, [[(60, 945), (100, 870), (165, 873), (207, 838), (240, 842), (268, 880), (268, 910), (240, 950), (150, 992), (90, 985)], [(522, 965), (545, 920), (590, 895), (640, 895), (665, 930), (662, 985), (600, 1006), (530, 992)]])
    table = np.zeros_like(lamp)
    table[953:] = 1
    table *= 1 - paws
    front = table.copy()
    front[:1062] = 0
    bones = np.zeros_like(lamp)
    base = np.median(a[1090:1300, 180:240])
    bones[1085:1310, 255:515] = ((a[1085:1310, 255:515] - base - 0.05) / 0.06).clip(0, 1)[..., None]
    cloth = (front * (1 - bones))[..., 0]  # the cloth is flat, whatever the picture's edge did
    a = a * (1 - cloth) + base * cloth
    round_eye = lambda x, y, w, h: [(x + w * math.cos(q / 8 * math.pi), y + h * math.sin(q / 8 * math.pi)) for q in range(16)]
    eyes = mask_of(k, size, [round_eye(x, 513, 17, 10) for x in (310, 459)])
    pupils = mask_of(k, size, [round_eye(x, 512, 8, 9) for x in (311, 458)])
    skin = skin * (1 - vest) + grained((92, 58, 40)) * vest
    skin = skin * (1 - table) + grained((150, 74, 40)) * table
    skin = skin * (1 - front) + grained((40, 92, 62)) * front
    for m, colour in ((lamp, (232, 180, 78)), (cards, (246, 236, 212)), (tie, (168, 42, 28)), (nose, (40, 26, 20)), (eyes, (250, 240, 215)), (pupils, (30, 16, 8)), (bones, (240, 228, 198))):
        skin = skin * (1 - m) + np.array(colour, float) * m
    where = carve(k, a, skin, lamp[..., 0] * 235, 700)
    k["scorch"](s, k["edge_dark"](k["whole"], 5, 0.4), (24, 8, 4))
    return s, {"thick": 16, "relief": where, "deep": 9}


def deck(k):
    """A ship from above: oak planks, a raised rail, hatches, two masts and a compass rose."""
    np, Image = k["np"], k["Image"]
    s = k["Sheet"](k["tone"](k["picture"]("oak"), 0.8, (0.98, 0.9, 0.8), 1.15), 140)
    dark, brass, red = (46, 28, 16), (228, 176, 80), (172, 52, 34)
    W, H = k["board"]["w"], k["board"]["h"]
    rng = np.random.default_rng(3)
    # Planks, each a slightly different brown, with a dark seam and staggered ends.
    a = np.asarray(s.colour, float)
    x = 2.0
    while x < W:
        a[:, round(x * S):round((x + 9) * S)] *= rng.uniform(0.84, 1.12)
        x += 9
    s.colour = Image.fromarray(a.clip(0, 255).astype("uint8"))
    for i in range(21):
        x = 2 + i * 9
        s.lay(k["line"]([(x, 0), (x, H)], 0.55), dark, 210, high=92)
        for y in range(20 + (i * 53) % 90, H, 92):
            s.lay(k["line"]([(x, y), (x + 9, y)], 0.5), dark, 210, high=92)
    rail = k["tone"](k["picture"]("walnut"), 1.25, (1.2, 0.82, 0.66))
    edge = k["board"]["rings"][0]
    s.lay(k["line"](edge + edge[:2], 14), rail, 85)
    street = k["line"](k["track"], k["street"] + 1.6)
    s.lay(k["line"](k["track"], k["street"] + 3), brass, 80, 200, 140)
    s.lay(street, k["tone"](k["picture"]("walnut"), 1.0, (1.05, 0.9, 0.8)), 100, 0, 124)
    s.lay(rings_of(k), (240, 194, 104), 90, 60)
    for p, q in k["board"]["lines"][:3]:
        s.lay(k["line"]([p, q], 1.0, False), brass, 80, 200, 138)
    # Hatches: a frame with a lattice over the dark hold.
    for cx, cy, w, h in ((92, 104, 30, 22), (92, 302, 38, 30)):
        box = lambda g: [(cx - w / 2 - g, cy - h / 2 - g), (cx + w / 2 + g, cy - h / 2 - g), (cx + w / 2 + g, cy + h / 2 + g), (cx - w / 2 - g, cy + h / 2 + g)]
        s.lay(k["poly"](box(3)), rail, 90, high=150)
        s.lay(k["poly"](box(0)), (14, 9, 6), 220, high=60)
        for i in range(1, round(w / 5)):
            s.lay(k["line"]([(cx - w / 2 + i * w / round(w / 5), cy - h / 2), (cx - w / 2 + i * w / round(w / 5), cy + h / 2)], 1.5, False), rail, 110, high=140)
        for i in range(1, round(h / 5)):
            s.lay(k["line"]([(cx - w / 2, cy - h / 2 + i * h / round(h / 5)), (cx + w / 2, cy - h / 2 + i * h / round(h / 5))], 1.5, False), rail, 110, high=140)
    # The compass rose.
    cx, cy = 92, 206
    circle = lambda r: [(cx + r * math.cos(math.radians(q)), cy + r * math.sin(math.radians(q))) for q in range(0, 364, 3)]
    s.lay(k["poly"](circle(39)), k["tone"](k["picture"]("walnut"), 0.85, (1.05, 0.88, 0.8)), 95, high=122)
    for r, w in ((39, 1.6), (34.5, 0.8), (17, 0.9)):
        s.lay(k["line"](circle(r), w), brass, 75, 220, 142)
    for turn, long, wide, colours in ((45, 25, 5.5, (red, (120, 34, 22))), (0, 37, 7.5, (brass, (150, 108, 42)))):
        for i in range(4):
            q = math.radians(turn + i * 90)
            tip = (cx + long * math.sin(q), cy - long * math.cos(q))
            for side, colour in zip((-1, 1), colours):
                d = q + side * math.radians(45)
                s.lay(k["poly"]([(cx, cy), (cx + wide * math.sin(d), cy - wide * math.cos(d)), tip]), colour, 80, 210 if turn == 0 else 0, 138)
    k["scorch"](s, k["edge_dark"](k["whole"], 5, 0.35), (16, 8, 4))
    return s, {"thick": 14, "rail": 5.2, "masts": [[92, 138, 7], [92, 268, 7]]}


def tartan(k):
    """Tartan ware, as made in Mauchline in the 1800s: lacquered tartan, satinwood for the holes, a pewter thistle."""
    np, Image, ImageFilter = k["np"], k["Image"], k["ImageFilter"]
    W, H = k["size"]
    green, navy, purple, cream, amber = (24, 74, 56), (22, 34, 58), (112, 62, 124), (232, 222, 198), (206, 134, 54)
    sett = [(green, 13), (navy, 5), (green, 4), (navy, 9), (purple, 8), (navy, 1.5), (purple, 1.5), (amber, 0.9), (purple, 1.5), (navy, 1.5), (purple, 8), (navy, 9), (cream, 1.0), (navy, 5)]
    line = np.concatenate([np.tile(np.array(c, float), (round(w * S * 0.8), 1)) for c, w in sett])
    stripes = lambda n, mid: line[(np.arange(n) - n // 2 + round(mid * S * 0.8)) % len(line)]
    warp, weft = stripes(W, 6.5)[None, :, :], stripes(H, 6.5)[:, None, :]
    ys, xs = np.mgrid[0:H, 0:W]
    over = (((xs + ys) // 5) % 2)[..., None]  # a twill: the threads cross on the slant
    cloth = np.asarray(Image.fromarray((warp * over + weft * (1 - over)).astype("uint8")).filter(ImageFilter.GaussianBlur(0.8)), float)
    s = k["Sheet"](Image.fromarray((cloth * 1.12).clip(0, 255).astype("uint8")), 70)
    satin = k["tone"](k["picture"]("oak"), 1.18, (1.0, 0.98, 0.92), 0.8)
    pewter, black = (190, 198, 200), (26, 20, 16)
    wide = k["street"]
    street = k["track"] + [k["board"]["finish"]]
    s.lay(k["line"](street, wide + 6.6), black, 80, high=134)
    s.lay(k["line"](street, wide + 4.8), satin, 75, high=134)
    s.lay(k["line"](street, wide + 2.8), black, 80, high=130)
    s.lay(k["line"](street, wide + 2.0), satin, 75, high=130)
    s.lay(rings_of(k), black, 90)
    for p, q in k["board"]["lines"]:
        s.lay(k["line"]([p, q], 1.0, False), black, 90)
    side = 46 * S
    cx, cy = 92, 100
    round_ = k["blank"]()
    round_[1].ellipse(((cx - 24) * S, (cy - 24) * S, (cx + 24) * S, (cy + 24) * S), fill=255)
    s.lay(round_[0], (30, 42, 40), 90, 60, 150)
    mark = Image.open(k["art"] / "thistle.jpg").convert("L").resize((side, side), Image.LANCZOS).point(lambda v: 255 - v)
    m = Image.new("L", k["size"], 0)
    m.paste(mark, (round(cx * S - side / 2), round(cy * S - side / 2)))
    s.lay(m, pewter, 80, 230, 200)
    rim = k["board"]["rings"][0]
    s.lay(k["line"](rim + rim[:2], 4.4), black, 70, high=134)
    s.lay(k["line"](rim + rim[:2], 2.6), pewter, 80, 230, 140)
    return s, {"thick": 14}


def clouds(k, shape, cells, seed):
    """Soft noise from 0 to 1, in a few sizes: (cells across, weight) for each."""
    np, Image = k["np"], k["Image"]
    rng = np.random.default_rng(seed)
    total = np.zeros(shape)
    for n, weight in cells:
        small = Image.fromarray((rng.random((max(2, round(n * shape[0] / shape[1])), n)) * 255).astype("uint8"))
        total += np.asarray(small.resize((shape[1], shape[0]), Image.BICUBIC), float) / 255 * weight
    return total / sum(w for _, w in cells)


def summit(k):
    """A slab of maple with its bark on, and a mountain and lake in the middle, cut in layers like a map."""
    np, Image = k["np"], k["Image"]
    s = k["Sheet"](k["tone"](k["picture"]("oak"), 1.12, (1.0, 0.96, 0.88), 0.9), 110)
    burnt, wide = (58, 36, 20), k["street"]
    rim = k["ImageChops"].subtract(k["line"](k["track"], wide + 3.8), k["line"](k["track"], wide + 2.8))
    s.lay(rim, burnt, 190, high=100)
    s.lay(rings_of(k), burnt, 150)
    for a, b in k["board"]["lines"]:
        s.lay(k["line"]([a, b], 1.0, False), burnt, 190, high=100)
    ring = k["board"]["rings"][1]
    s.lay(k["line"](ring + ring[:2], 2.4), burnt, 150, high=110)
    # Bark on the two long sides.
    for side in (0, 1):
        edge = [p for p in k["board"]["rings"][0] if (p[0] > 160) == bool(side) and 4 < p[1] < 370.2 and (p[0] < 20 or p[0] > 164)]
        s.lay(k["line"](sorted(edge, key=lambda p: p[1]), 5.5), k["tone"](k["picture"]("walnut"), 0.55, (1.0, 0.86, 0.72)), 230, high=150)
    # The land, seen from straight above: one peak, a ridge, a river and a lake.
    h, w = 1168, 416
    ys, xs = np.mgrid[0:h, 0:w] / w
    rough = clouds(k, (h, w), ((3, 0.45), (7, 0.32), (16, 0.17), (40, 0.06)), 31)
    turn = np.arctan2(ys - 0.92, xs - 0.52)
    far = np.hypot((xs - 0.52) * 1.05, (ys - 0.92) * 0.8)
    land = 1.04 - far * (1.1 + 0.16 * np.cos(turn * 3 + 0.9)) + (rough - 0.5) * 0.4 * far.clip(0.15, 1)
    second = 0.62 - np.hypot((xs - 0.12) * 1.1, ys - 0.12) * 0.9 + (rough - 0.5) * 0.4
    third = 0.55 - np.hypot(xs - 0.98, (ys - 2.72) * 0.9) * 0.8 + (rough - 0.5) * 0.4
    land = np.maximum(np.maximum(land, second), third)
    lake = np.hypot((xs - 0.42) / 0.44, (ys - 2.2) / 0.36) + (rough - 0.5) * 1.1
    river = np.abs(xs - (0.42 + 0.16 * np.sin(ys * 5.2)) - (rough - 0.5) * 0.25) / 0.035
    wet = (lake < 1) | ((river < 1) & (ys > 2.4))
    steps = 10
    level = np.ceil(land.clip(0.02, 0.999) * steps)
    level[wet] = 0
    ramp = np.array([(38, 104, 140), (36, 74, 58), (48, 92, 68), (70, 112, 76), (112, 132, 86), (156, 142, 98), (150, 118, 84), (124, 96, 78), (150, 146, 144), (214, 220, 222), (248, 250, 250)], float)
    wood = np.asarray(k["tone"](k["picture"]("oak", (w, h)), 1.0), float) / 255
    skin = ramp[level.astype(int)] * (0.72 + wood.mean(-1, keepdims=True) * 0.55)
    # A dark burned edge where each layer was cut.
    cut = np.zeros((h, w), bool)
    cut[1:] |= level[1:] != level[:-1]
    cut[:, 1:] |= level[:, 1:] != level[:, :-1]
    skin[cut] *= 0.55
    where = carve(k, 0.04 + level / steps * 0.8, skin, np.zeros((h, w)))
    return s, {"thick": 16, "relief": where, "deep": 10}


def guitar(k):
    """A guitar painted for a fiesta: red lacquer, a flowered sound hole, and a sugar skull in marigolds."""
    np, Image = k["np"], k["Image"]
    s = k["Sheet"](k["tone"](k["picture"]("walnut"), 1.5, (1.35, 0.52, 0.36)), 60)
    gold, cream, pink, teal, plum = (246, 178, 62), (250, 236, 206), (226, 62, 128), (34, 170, 160), (44, 16, 54)
    circle = lambda cx, cy, r: [(cx + r * math.cos(math.radians(q)), cy + r * math.sin(math.radians(q))) for q in range(0, 366, 3)]
    # The neck and head are dark, as on a real one.
    s.lay(k["poly"]([(60, 0), (124, 0), (116, 46), (114.5, 160), (69.5, 160), (68, 46)]), k["tone"](k["picture"]("walnut"), 0.85, (1.0, 0.72, 0.62)), 80)
    rim = k["board"]["rings"][0]
    s.lay(k["line"](rim + rim[:2], 5.2), cream, 80, high=134)
    s.lay(k["line"](rim + rim[:2], 3.4), plum, 80, high=130)
    wide = k["street"]
    s.lay(k["line"](k["track"], wide + 3.6), gold, 75, 140, 138)
    s.lay(k["line"](k["track"], wide + 2.2), (112, 48, 128), 75, high=126)
    s.lay(rings_of(k), gold, 90, 60)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), cream, 90, high=138)
    # The sound hole, with a ring of petals and dots.
    cx, cy = 92, 206
    s.lay(k["poly"](circle(cx, cy, 31)), plum, 80, high=130)
    for n in range(20):
        q = n / 20 * math.tau
        x, y = cx + 25 * math.cos(q), cy + 25 * math.sin(q)
        petal = [(x + 5 * math.cos(v) * math.cos(q) - 3.1 * math.sin(v) * math.sin(q), y + 5 * math.cos(v) * math.sin(q) + 3.1 * math.sin(v) * math.cos(q)) for v in (i / 24 * math.tau for i in range(24))]
        s.lay(k["poly"](petal), (gold, pink, teal, cream)[n % 4], 85, high=138)
    for r, w, colour in ((31, 1.3, gold), (18.2, 1.8, gold)):
        s.lay(k["line"](circle(cx, cy, r), w), colour, 75, 140, 140)
    s.lay(k["poly"](circle(cx, cy, 17.4)), (12, 5, 4), 230, high=40)
    # The skull and its marigolds, from the ace of this theme.
    ace = Image.open(ROOT / "art" / "salsa-dancing" / "face-A.jpg").convert("RGB")
    a = np.asarray(ace, float)
    paper = np.median(a[:60].reshape(-1, 3), 0)
    drawn = np.abs(a - paper).sum(-1) > 90
    cols, rows = np.where(drawn.mean(0) > 0.03)[0], np.where(drawn.mean(1) > 0.03)[0]
    mx, my, half = (cols[0] + cols[-1]) // 2, (rows[0] + rows[-1]) // 2, max(cols[-1] - cols[0], rows[-1] - rows[0]) // 2 + 4
    side = round(92 * S)
    art = ace.crop((mx - half, my - half, mx + half, my + half)).resize((side, side), Image.LANCZOS)
    # Paper colour outside the flowers is not part of the picture; inside, the skull is.
    seen = Image.fromarray(((np.abs(np.asarray(art, float) - paper).sum(-1) > 90) * 255).astype("uint8"))
    flood = seen.filter(k["ImageFilter"].MaxFilter(9)).copy()
    for corner in ((0, 0), (side - 1, 0), (0, side - 1), (side - 1, side - 1)):
        if flood.getpixel(corner) == 0:
            k["ImageDraw"].floodfill(flood, corner, 128)
    shape = flood.point(lambda v: 0 if v == 128 else 255).filter(k["ImageFilter"].MinFilter(9))
    sheet, m = Image.new("RGB", k["size"]), Image.new("L", k["size"], 0)
    spot = (round(92 * S - side / 2), round(302 * S - side / 2))
    sheet.paste(art, spot)
    m.paste(shape, spot)
    s.lay(m, sheet, 85, high=136)
    # Small flowers and dots where there is room.
    for x, y, colour in ((92, 246, teal), (80, 249, pink), (104, 249, pink), (69, 255, gold), (115, 255, gold), (61, 230, pink), (123, 230, pink)):
        s.lay(k["poly"](circle(x, y, 2.2)), colour, 85, high=136)
        s.lay(k["poly"](circle(x, y, 0.8)), cream, 85, high=138)
    # Mother-of-pearl dots up the neck.
    for y in (40, 64, 88, 112, 136):
        s.lay(k["poly"](circle(92, y, 2)), cream, 60, high=134)
    k["scorch"](s, k["edge_dark"](k["whole"], 5, 0.25), (20, 4, 8))
    last_ring(k, s, gold, 200)
    return s, {"thick": 14, "coat": 0.4}


def film(k):
    """A strip of old film with four frames from films that never were."""
    np, Image = k["np"], k["Image"]
    s = k["Sheet"](Image.new("RGB", k["size"], (30, 27, 32)), 70)
    grain = (clouds(k, (k["size"][1], k["size"][0]), ((60, 0.5), (200, 0.5)), 4)[..., None] - 0.5) * 12
    s.colour = Image.fromarray((np.asarray(s.colour, float) + grain).clip(0, 255).astype("uint8"))
    gold, silver = (230, 190, 106), (196, 194, 190)
    wide = k["street"]
    s.lay(k["line"](k["track"], wide + 3.8), gold, 70, 220, 138)
    s.lay(k["line"](k["track"], wide + 2.4), (132, 30, 44), 90, 0, 124)
    s.lay(rings_of(k), gold, 80, 120)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), gold, 75, 220, 138)
    grid = np.asarray(Image.open(k["art"] / "film-frames.jpg").convert("L"), float)
    n = grid.shape[0]
    cell, gap = 70, 7
    top = 187 - (cell * 4 + gap * 3) / 2
    for i in range(4):
        cx, cy = (0.03 + 0.5 * (i % 2)) * n, (0.03 + 0.5 * (i // 2)) * n
        part = Image.fromarray(grid[round(cy):round(cy + 0.44 * n), round(cx):round(cx + 0.44 * n)].clip(0, 255).astype("uint8"))
        side = cell * S
        part = k["tone"](part.resize((side, side), Image.LANCZOS).convert("RGB"), 1.25, (1.0, 0.97, 0.9), 0.85)
        x, y = 92 - cell / 2, top + i * (cell + gap)
        frame = lambda g, r=3: [(px + r * math.cos(math.radians(q)), py + r * math.sin(math.radians(q))) for px, py, q0 in ((x - g + cell + 2 * g - r, y - g + r, -90), (x + cell + g - r, y + cell + g - r, 0), (x - g + r, y + cell + g - r, 90), (x - g + r, y - g + r, 180)) for q in range(q0, q0 + 91, 15)]
        s.lay(k["poly"](frame(1.0)), silver, 70, 160, 134)
        sheet = Image.new("RGB", k["size"])
        sheet.paste(part, (round(x * S), round(y * S)))
        s.lay(k["poly"](frame(0)), sheet, 55, 0, 126)
    # A thin gold line round each side's holes in the film.
    for i in range(20):
        y = 11 + i * 18
        for x in (16, 158):
            s.lay(k["line"]([(x, y), (x + 10, y), (x + 10, y + 8), (x, y + 8), (x, y), (x + 10, y)], 1.4), (84, 78, 86), 70, 60, 136)
    last_ring(k, s, gold, 200)
    return s, {"thick": 9, "coat": 0.5}


def temple(k):
    """A white marble temple with gold lines, and the goddess's owl on her column between the pillars."""
    np, Image = k["np"], k["Image"]
    W, H = k["size"]
    n = clouds(k, (H, W), ((5, 0.45), (12, 0.3), (30, 0.17), (80, 0.08)), 21)
    ys, xs = np.mgrid[0:H, 0:W] / S
    vein = lambda f, slant, seed_shift, thin: (1 - np.abs(np.sin((xs * slant + ys) * f + n * 13 + seed_shift))) ** thin
    marble = 232 - vein(0.035, 0.8, 0, 14) * 62 - vein(0.06, -0.6, 2, 24) * 34 + (n - 0.5) * 26
    s = k["Sheet"](Image.fromarray((marble[..., None] * np.array([1.0, 0.985, 0.955])).clip(0, 255).astype("uint8")), 75)
    gold, blue, clay = (226, 170, 62), (24, 66, 104), (190, 88, 48)
    wide = k["street"]
    s.lay(k["line"](k["track"], wide + 4.2), gold, 75, 225, 138)
    s.lay(k["line"](k["track"], wide + 2.8), (28, 74, 118), 80, 0, 124)
    s.lay(rings_of(k), gold, 80, 160)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), gold, 75, 225, 138)
    ring = k["board"]["rings"][1]
    s.lay(k["line"](ring + ring[:2], 2.6), gold, 75, 225, 138)
    # The gable: blue behind, gold round it, a sun rising in the middle.
    gable = [(92, 11.5), (156, 48), (28, 48)]
    s.lay(k["poly"](gable), blue, 100, 0, 118)
    for i in range(-4, 5):
        q = math.radians(i * 20)
        long = 25 - abs(i) * 1.6
        s.lay(k["line"]([(92 + 11 * math.sin(q), 47 - 11 * math.cos(q)), (92 + long * math.sin(q), 47 - long * math.cos(q))], 2.0 - abs(i) * 0.12), gold, 75, 225, 140)
    s.lay(k["poly"]([(92 + 8.5 * math.cos(math.radians(q)), 47 + 8.5 * math.sin(math.radians(q))) for q in range(180, 361, 6)]), gold, 75, 225, 144)
    s.lay(k["line"](gable + gable[:2], 1.8), gold, 75, 225, 140)
    # A Greek key under the gable.
    x = 9.0
    while x < 172:
        s.lay(k["line"]([(x, 61.5), (x, 55.5), (x + 6, 55.5), (x + 6, 60), (x + 2.6, 60), (x + 2.6, 57.8)], 0.95, False), clay, 90, high=112)
        s.lay(k["line"]([(x, 61.5), (x + 8.3, 61.5)], 0.95, False), clay, 90, high=112)
        x += 8.3
    # The owl.
    a = np.maximum(np.asarray(Image.open(k["art"] / "owl-relief.jpg").convert("L"), float) / 255, 0.1)
    size = (a.shape[1], a.shape[0])
    lift = ((a - 0.2) / 0.12).clip(0, 1)[..., None]
    skin = np.array([20, 58, 94.]) * (1 - lift) + np.array([238, 232, 220.]) * lift * (0.72 + 0.36 * a[..., None])
    grid = np.mgrid[0:size[1], 0:size[0]]
    metal = np.zeros(a.shape)
    return s, {"thick": 16, "coat": 0.25, **owl(k, a, skin, metal, lift[..., 0], grid)}


def owl(k, a, skin, metal, lift, grid):
    """Colours the owl's carving: gold sun, wreath, leaves and eyes, on a white bird."""
    np = k["np"]
    ys, xs = grid
    h, w = a.shape
    gold = np.array([232, 178, 74.])
    # Traced on the carving, as parts of its width and height.
    u, v = xs / w, ys / h
    bird = mask_of(k, (w, h), [[(p * w, q * h) for p, q in ((0.31, 0.27), (0.42, 0.295), (0.5, 0.31), (0.58, 0.295), (0.70, 0.27), (0.70, 0.37), (0.67, 0.405), (0.76, 0.44), (0.76, 0.60), (0.70, 0.61), (0.64, 0.66), (0.36, 0.66), (0.30, 0.61), (0.25, 0.60), (0.25, 0.44), (0.34, 0.405), (0.31, 0.37))]])[..., 0]
    column = ((v > 0.62) & (np.abs(u - 0.5) < np.where((v < 0.675) | (v > 0.825), 0.2, 0.148))).astype(float)
    shiny = lift * (1 - bird) * (1 - column)
    skin = skin * (1 - shiny[..., None]) + gold * (0.75 + 0.35 * a[..., None]) * shiny[..., None]
    for x in (0.419, 0.581):
        r = np.hypot((u - x) * w, (v - 0.338) * h) / w
        eye, pupil = ((0.052 - r) / 0.006).clip(0, 1)[..., None], ((0.026 - r) / 0.006).clip(0, 1)[..., None]
        skin = skin * (1 - eye) + gold * eye
        skin = skin * (1 - pupil) + np.array([20, 24, 30.]) * pupil
    return {"relief": carve(k, a, skin, shiny * 230), "deep": 9}


def orrery(k):
    """A brass model of the planets on black: one great planet, and its moons on their orbits."""
    np, Image = k["np"], k["Image"]
    W, H = k["size"]
    s = k["Sheet"](Image.new("RGB", k["size"], (13, 16, 24)), 90)
    brass = (228, 176, 88)
    rng = np.random.default_rng(9)
    m, d = k["blank"]()
    for _ in range(420):
        x, y, r = rng.uniform(0, W), rng.uniform(0, H), 0.12 + rng.random() ** 4 * 0.55
        d.ellipse((x - r * S, y - r * S, x + r * S, y + r * S), fill=int(rng.uniform(90, 255)))
    s.lay(m, (222, 232, 250), 80)
    wide = k["street"]
    s.lay(k["line"](k["track"], wide + 4.0), brass, 70, 235, 140)
    s.lay(k["line"](k["track"], wide + 2.6), (46, 62, 100), 90, 0, 124)
    s.lay(rings_of(k), brass, 80, 160)
    for a, b in k["board"]["lines"][:3]:
        s.lay(k["line"]([a, b], 1.0, False), brass, 75, 235, 138)
    c = k["board"]["w"] / 2
    circle = lambda r: [(c + r * math.cos(math.radians(q)), c + r * math.sin(math.radians(q))) for q in range(0, 364, 2)]
    for r, w in ((46, 0.8), (55, 0.8)):
        s.lay(k["line"](circle(r), w), brass, 70, 235, 140)
    for q in range(0, 360, 10):
        x, y = math.cos(math.radians(q)), math.sin(math.radians(q))
        s.lay(k["line"]([(c + 55 * x, c + 55 * y), (c + (57 if q % 30 else 58.5) * x, c + (57 if q % 30 else 58.5) * y)], 0.7, False), brass, 70, 235, 140)
    rim = k["board"]["rings"][0]
    s.lay(k["line"](rim + rim[:2], 4.6), brass, 75, 235, 142)
    # The planet's picture, cut to its disc.
    pic = Image.open(k["art"] / "gas-giant.jpg").convert("RGB")
    a = np.asarray(pic, float).max(-1) > 24
    cols, rows = np.where(a.mean(0) > 0.05)[0], np.where(a.mean(1) > 0.05)[0]
    pic.crop((int(cols[0]) + 6, int(rows[0]) + 6, int(cols[-1]) - 6, int(rows[-1]) - 6)).resize((700, 700), Image.LANCZOS).save(k["folder"] / "planet.png")
    at = lambda r, q: [c + r * math.cos(math.radians(q)), c + r * math.sin(math.radians(q))]
    moons = [[*at(46, 205), 4.2, [0.62, 0.62, 0.64]], [*at(46, 330), 2.6, [0.6, 0.26, 0.12]], [*at(55, 62), 5.0, [0.28, 0.5, 0.72]], [*at(55, 150), 3.0, [0.78, 0.68, 0.46]]]
    last_ring(k, s, brass, 200)
    return s, {"thick": 14, "planet": [c, c, 36], "moons": moons, "coat": 0.3}


LOOKS = {"racetrack": walnut, "stave": oak, "cat-stone": stone, "spiral": resin, "oval-dog": bulldog, "ship": deck, "tartan": tartan,
         "summit": summit, "guitar": guitar, "film": film, "temple": temple, "orrery": orrery}


# ---------------------------------------------------------------- the workshop, inside Blender

def build(folder, quick):
    import bmesh
    import bpy
    from mathutils import Vector

    folder = Path(folder)
    board = json.loads((folder / "board.json").read_text())
    W, H, look = board["w"], board["h"], board["look"]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    # Units: a hundredth of a board unit, so lights behave. y goes up here and down in the game.
    U = 0.01
    at = lambda x, y, z=0.0: Vector(((x - W / 2) * U, (H / 2 - y) * U, z * U))

    def image_node(nodes, links, name, vector, data):
        node = nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(str(folder / f"{name}.png"))
        if data:
            node.image.colorspace_settings.name = "Non-Color"
        node.extension = "EXTEND"
        links.new(vector, node.inputs["Vector"])
        return node.outputs["Color"]

    def material(name, box, sheets, bump=0.0, coat=0.0, dark=False):
        """A surface from painted sheets, laid flat over `box` as seen from above."""
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        shade = nodes["Principled BSDF"]
        where = nodes.new("ShaderNodeNewGeometry").outputs["Position"]
        low, high = at(box[0], box[3]), at(box[2], box[1])
        fit = nodes.new("ShaderNodeVectorMath"); fit.operation = "SUBTRACT"
        links.new(where, fit.inputs[0]); fit.inputs[1].default_value = (low.x, low.y, 0)
        scale = nodes.new("ShaderNodeVectorMath"); scale.operation = "DIVIDE"
        links.new(fit.outputs[0], scale.inputs[0]); scale.inputs[1].default_value = (high.x - low.x, high.y - low.y, 1)
        uv = scale.outputs[0]
        # Inside a hole it is dark, whatever the board is made of.
        split = nodes.new("ShaderNodeSeparateXYZ"); links.new(where, split.inputs[0])
        lit = nodes.new("ShaderNodeMapRange"); links.new(split.outputs["Z"], lit.inputs["Value"])
        for socket, value in (("From Min", -1.6 * U), ("From Max", -0.45 * U), ("To Min", 0.03 if dark else 1), ("To Max", 1)):
            lit.inputs[socket].default_value = value
        shaded = nodes.new("ShaderNodeVectorMath"); shaded.operation = "MULTIPLY"
        links.new(image_node(nodes, links, sheets["colour"], uv, False), shaded.inputs[0])
        links.new(lit.outputs[0], shaded.inputs[1])
        links.new(shaded.outputs[0], shade.inputs["Base Color"])
        for key, socket in (("rough", "Roughness"), ("metal", "Metallic")):
            if isinstance(sheets.get(key), str):
                links.new(image_node(nodes, links, sheets[key], uv, True), shade.inputs[socket])
            elif key in sheets:
                shade.inputs[socket].default_value = sheets[key]
        if "glow" in sheets:
            links.new(shaded.outputs[0], shade.inputs["Emission Color"])
            links.new(image_node(nodes, links, sheets["glow"], uv, True), shade.inputs["Emission Strength"])
        if bump:
            node = nodes.new("ShaderNodeBump")
            node.inputs["Strength"].default_value = 1
            node.inputs["Distance"].default_value = bump * U
            links.new(image_node(nodes, links, sheets["high"], uv, True), node.inputs["Height"])
            links.new(node.outputs["Normal"], shade.inputs["Normal"])
        shade.inputs["Coat Weight"].default_value = coat
        shade.inputs["Coat Roughness"].default_value = 0.12
        return mat

    def plain(name, colour, rough, metal=0.0, worn=False):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        shade = mat.node_tree.nodes["Principled BSDF"]
        shade.inputs["Base Color"].default_value = (*colour, 1)
        shade.inputs["Roughness"].default_value = rough
        shade.inputs["Metallic"].default_value = metal
        if worn:  # hammered: soft dents that catch the light
            nodes, links = mat.node_tree.nodes, mat.node_tree.links
            noise, bump = nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeBump")
            noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 14, 1
            bump.inputs["Distance"].default_value = 0.006
            links.new(nodes.new("ShaderNodeNewGeometry").outputs["Position"], noise.inputs["Vector"])
            links.new(noise.outputs[0], bump.inputs["Height"])
            links.new(bump.outputs[0], shade.inputs["Normal"])
        return mat

    def slab(name, rings, thick, bevel, mat, top=0.0):
        """A flat piece cut to its rings: the first is the edge, the rest go right through it."""
        curve = bpy.data.curves.new(name, "CURVE")
        curve.dimensions, curve.fill_mode = "2D", "BOTH"
        for ring in rings:
            pts = [p for i, p in enumerate(ring) if i == 0 or math.dist(p, ring[i - 1]) > 0.05]
            if math.dist(pts[0], pts[-1]) < 0.05:
                pts = pts[:-1]
            # Needless points along a straight edge can leave Blender's fill with a gap.
            bend = lambda a, b, c: abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
            pts = [p for i, p in enumerate(pts) if bend(pts[i - 1], p, pts[(i + 1) % len(pts)]) > 1e-4]
            line = curve.splines.new("POLY")
            line.points.add(len(pts) - 1)
            for spot, p in zip(line.points, pts):
                v = at(*p)
                spot.co = (v.x, v.y, 0, 1)
            line.use_cyclic_u = True
        curve.extrude = (thick / 2 - bevel) * U
        curve.bevel_depth, curve.bevel_resolution, curve.offset = bevel * U, 3, -bevel * U
        thing = bpy.data.objects.new(name, curve)
        thing.location.z = (top - thick / 2) * U
        curve.materials.append(mat)
        scene.collection.objects.link(thing)
        return thing

    def drill(thing, holes, deep):
        """Cuts every hole, with a small countersink at its mouth, as a drill would."""
        verts, faces, n = [], [], 32
        for x, y, r in holes:
            first = len(verts)
            for z, wide in ((0.1, r + 0.24), (-0.35, r), (-deep, r)):
                verts += [tuple(at(x + wide * math.cos(i / n * 2 * math.pi), y - wide * math.sin(i / n * 2 * math.pi), z)) for i in range(n)]
            for ring in (0, n):
                faces += [(first + ring + i, first + ring + n + i, first + ring + n + (i + 1) % n, first + ring + (i + 1) % n) for i in range(n)]
            faces += [tuple(first + i for i in range(n)), tuple(first + 2 * n + i for i in reversed(range(n)))]
        mesh = bpy.data.meshes.new("drill")
        mesh.from_pydata(verts, [], faces)
        tool = bpy.data.objects.new("drill", mesh)
        scene.collection.objects.link(tool)
        tool.hide_render = True
        # A cut needs a solid, with its faces joined, not a curve.
        solid = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        join = bmesh.new()
        join.from_mesh(solid)
        bmesh.ops.remove_doubles(join, verts=join.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(join, faces=join.faces)
        join.to_mesh(solid)
        body = bpy.data.objects.new("body", solid)
        body.location = thing.location
        scene.collection.objects.link(body)
        thing.hide_render = True
        cut = body.modifiers.new("holes", "BOOLEAN")
        cut.operation, cut.solver, cut.object = "DIFFERENCE", "EXACT", tool

    holes = [(x, y, board["hole"]) for row in board["holes"] for x, y in row] + [(*board["finish"], board["hole"] * 1.45)]
    glossy = board["id"] == "spiral"
    face = material("face", (0, 0, W, H), dict(colour="colour", rough="rough", metal="metal", high="high", **({"glow": "glow"} if glossy else {})),
                    bump=2.2, coat=0.55 if glossy else look.get("coat", 0.18), dark=True)
    drill(slab("board", board["rings"], look["thick"], 0.8, face), holes, look["thick"] - 1.5)
    if "relief" in look:
        import numpy as np
        x0, y0, x1, y1 = look["relief"]
        pic = bpy.data.images.load(str(folder / "relief.png"))
        pic.colorspace_settings.name = "Non-Color"
        pw, ph = pic.size
        tall = np.array(pic.pixels[:]).reshape(ph, pw, 4)[..., 0]
        nx, ny = (330, 810) if not quick else (165, 405)
        grid = tall[np.linspace(0, ph - 1, ny).astype(int)][:, np.linspace(0, pw - 1, nx).astype(int)]
        for _ in range(2):  # take the picture's fine noise off, or the stone looks sandy
            p = np.pad(grid, 1, mode="edge")
            grid = (p[1:-1, 1:-1] * 4 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8
        deep = look["deep"]
        verts = [tuple(at(x0 - 0.5 + (x1 - x0 + 1) * i / (nx - 1), y1 + 0.5 - (y1 - y0 + 1) * j / (ny - 1), -deep + 1.0 + grid[j, i] * (deep + 1.5))) for j in range(ny) for i in range(nx)]
        # Only what shows in the window, or it would be seen through the holes beside it.
        ring = np.array(board["rings"][1])
        px, py = np.meshgrid(x0 - 0.5 + (x1 - x0 + 1) * np.arange(nx) / (nx - 1), y0 - 0.5 + (y1 - y0 + 1) * np.arange(ny) / (ny - 1))
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        px, py = cx + (px - cx) * 0.97, cy + (py - cy) * 0.985
        seen = np.zeros(px.shape, bool)
        for (ax, ay), (bx, by) in zip(ring, np.roll(ring, 1, axis=0)):
            if ay != by:
                seen ^= ((ay > py) != (by > py)) & (px < (bx - ax) * (py - ay) / (by - ay) + ax)
        seen = seen[::-1]
        faces = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1) if seen[j, i]]
        mesh = bpy.data.meshes.new("relief")
        mesh.from_pydata(verts, [], faces)
        mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
        mesh.materials.append(material("carving", (x0, y0, x1, y1), dict(colour="relief-colour", metal="relief-metal", rough=0.42), coat=0.1))
        scene.collection.objects.link(bpy.data.objects.new("relief", mesh))

    if "rail" in look:
        # A raised rail round the edge, as wide as `rail`: the outline, and the same line moved inwards.
        ring = [p for i, p in enumerate(board["rings"][0]) if i % 3 == 0]
        inner = []
        for i, (x, y) in enumerate(ring):
            (ax, ay), (bx, by) = ring[i - 2], ring[(i + 2) % len(ring)]
            long = math.hypot(bx - ax, by - ay) or 1
            inner.append((x - (by - ay) / long * look["rail"], y + (bx - ax) / long * look["rail"]))
        slab("rail", [ring, inner], 5, 0.9, face, top=3.2)

    for x, y, r in look.get("masts", []):
        for wide, top, mat in ((r + 2, 1.6, plain("iron", (0.5, 0.36, 0.14), 0.35, 1.0)), (r, 6, plain("mast", (0.2, 0.1, 0.045), 0.5))):
            slab("mast", [[(x + wide * math.cos(i / 40 * math.tau), y + wide * math.sin(i / 40 * math.tau)) for i in range(40)]], top + 2, 0.8, mat, top=top)

    def ball(x, y, r, mat):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=r * U, location=at(x, y, 0.5))
        bpy.context.object.scale.z = 0.7
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(mat)

    if "planet" in look:
        x, y, r = look["planet"]
        ball(x, y, r, material("planet", (x - r, y - r, x + r, y + r), dict(colour="planet", rough=0.55)))
    for x, y, r, colour in look.get("moons", []):
        ball(x, y, r, plain("moon", colour, 0.5))

    if "bands" in look:
        iron, rivet = plain("iron", (0.16, 0.145, 0.135), 0.38, 1.0, worn=True), plain("rivet", (0.36, 0.32, 0.28), 0.32, 1.0)
        for y0, y1 in look["bands"]:
            wide = lambda y: [f([p[0] for p in board["rings"][0] if abs(p[1] - y) < 2.5]) for f in (min, max)]
            (a, b), (c, d) = wide(y0), wide(y1)
            slab("band", [[(a - 1.6, y0), (b + 1.6, y0), (d + 1.6, y1), (c - 1.6, y1)]], 4, 0.5, iron, top=1.6)
            for x in (a + 11, a + 24, b - 24, b - 11):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=3.1 * U, location=at(x, (y0 + y1) / 2, 1.4))
                bpy.context.object.scale.z = 0.5
                bpy.ops.object.shade_smooth()
                bpy.context.object.data.materials.append(rivet)

    def lamp(where, size, power, colour):
        data = bpy.data.lights.new("lamp", "AREA")
        data.size, data.energy, data.color = size, power, colour
        thing = bpy.data.objects.new("lamp", data)
        thing.location = where
        thing.rotation_euler = (-Vector(where)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(thing)

    lamp((-2.6, 2.6, 3.2), 0.9, 105, (1.0, 0.95, 0.88))  # upper left, as on the cards
    lamp((3.0, -1.5, 3.0), 3.0, 26, (0.82, 0.9, 1.0))
    lamp((0.3, 3.4, 1.4), 2.0, 22, (1, 1, 1))
    world = bpy.data.worlds.new("w"); scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.52, 0.56, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.35

    eye = bpy.data.cameras.new("eye")
    eye.type, eye.ortho_scale = "ORTHO", max(W, H) * U
    camera = bpy.data.objects.new("eye", eye)
    camera.location.z = 5
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = "GPU"
    except Exception as error:
        print("no graphics card:", error)
    scene.cycles.samples = 48 if quick else 160
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = W * OUT, H * OUT
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = str(folder / "render.png")
    bpy.ops.render.render(write_still=True)


def main():
    from PIL import Image

    names = [a for a in sys.argv[1:] if not a.startswith("--")] or list(LOOKS)
    quick = "--quick" in sys.argv
    blender = os.environ.get("BLENDER", r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe")
    out = ROOT / "public" / "themes" / "boards"
    out.mkdir(parents=True, exist_ok=True)
    def make(name):
        got = subprocess.run(["npx", "tsx", "scripts/board-points.ts", name], cwd=ROOT, capture_output=True, text=True, shell=os.name == "nt")
        if got.returncode:
            raise SystemExit(f"{name}: {got.stderr}")
        board = {"id": name, **json.loads(got.stdout)}
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            board["look"] = paint(board, name, folder)
            (folder / "board.json").write_text(json.dumps(board))
            run = subprocess.run([blender, "-b", "--factory-startup", "-P", __file__, "--", temp, "quick" if quick else "full"], capture_output=True, text=True)
            if not (folder / "render.png").exists():
                raise SystemExit(run.stdout[-3000:] + run.stderr[-3000:])
            picture = Image.open(folder / "render.png")
            picture.load()
        picture.save(out / f"{name}.webp", quality=86, method=6)
        print(f"{name}: {picture.width}x{picture.height}, {(out / f'{name}.webp').stat().st_size // 1024} KB")

    # Two at a time: the painting is slow, and one graphics card can light two small pictures.
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(make, names))


if "bpy" in sys.modules or "--" in sys.argv:
    build(sys.argv[sys.argv.index("--") + 1], sys.argv[-1] == "quick")
elif __name__ == "__main__":
    main()
