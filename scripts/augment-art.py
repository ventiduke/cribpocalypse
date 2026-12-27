"""Cuts the sheets of augment pictures into one picture for each augment.

    python scripts/augment-art.py

Reads art/augments/ (the set every theme shares: gold and enamel pins) and writes
public/themes/augments/<id>.webp. Reads art/quantum-augments/ and writes the ones Quantum Resonance
lacked to art/quantum-resonance/, for `npm run theme:art`. `holds` in prompts.json says which
augment is where on a sheet of nine. A picture on its own is named for its augment, and is used
instead of the one on a sheet. A name that starts with _ is not an augment: a star, a lock, a chest.
Needs Pillow and numpy.
"""

import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def cut(picture):
    """The emblem, centred on a square of its own background with a little room round it."""
    a = np.asarray(picture, float)
    edge = np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3), a[:, :6].reshape(-1, 3), a[:, -6:].reshape(-1, 3)])
    ground = np.median(edge, 0)
    drawn = np.abs(a - ground).sum(-1) > 70
    cols, rows = np.where(drawn.sum(0) > 1)[0], np.where(drawn.sum(1) > 1)[0]
    x, y = (cols[0] + cols[-1]) / 2, (rows[0] + rows[-1]) / 2
    side = max(cols[-1] - cols[0], rows[-1] - rows[0]) * 1.16
    whole = Image.new("RGB", (round(side), round(side)), tuple(int(v) for v in ground))
    whole.paste(picture, (round(side / 2 - x), round(side / 2 - y)))
    return whole


def pieces(folder):
    found = {}
    for p in json.loads((folder / "prompts.json").read_text(encoding="utf-8"))["pictures"]:
        image = Image.open(folder / f"{p['name']}.jpg").convert("RGB")
        if "holds" not in p:
            found[p["name"]] = cut(image)
            continue
        third = image.width / 3
        for i, name in enumerate(p["holds"]):
            x, y = i % 3 * third, i // 3 * third
            found.setdefault(name, cut(image.crop((round(x), round(y), round(x + third), round(y + third)))))
    return found


def main():
    out = ROOT / "public" / "themes" / "augments"
    out.mkdir(parents=True, exist_ok=True)
    shared = pieces(ROOT / "art" / "augments")
    for name, image in shared.items():
        image.resize((288, 288), Image.LANCZOS).save(out / f"{name.lstrip('_')}.webp", quality=84, method=6)
    own = pieces(ROOT / "art" / "quantum-augments")
    for name, image in own.items():
        image.resize((512, 512), Image.LANCZOS).save(ROOT / "art" / "quantum-resonance" / f"augment-{name}.jpg", quality=92)
    print(f"{len(shared)} shared, {len(own)} for Quantum Resonance, {sum(f.stat().st_size for f in out.iterdir()) // 1024} KB")


main()
