"""Pictures for a theme from the Gemini API, with the cost shown first and a limit it will not pass.

    python scripts/gemini.py run <theme-id> [--only king,table] [--dry-run]   make pictures
    python scripts/gemini.py count                                            what has been spent
    python scripts/gemini.py sheet OUT.jpg A.png B.png ...                    pictures side by side

The prompts are art/<theme-id>/prompts.json: {"style": "added to every prompt", "pictures":
[{"name", "prompt", "aspect": "3:4", "match": ["face-K"]}]}. `match` names pictures already chosen
(art/<theme-id>/<name>.jpg) to send along as the look to follow.

Tries go to art/raw/<theme-id>/ (not in git). Copy the good ones to art/<theme-id>/ and run
`npm run theme:art`. Every picture bought is written to art/ledger.json, which the limits are
counted from. Needs Pillow, and GEMINI_API_KEY in the environment. The key is never printed or saved.
"""

import argparse
import base64
import datetime
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw

ART = Path(__file__).resolve().parents[1] / "art"
LEDGER = ART / "ledger.json"

# Dollars, checked 2026-12-22 at https://ai.google.dev/gemini-api/docs/pricing (Standard tier).
MODEL, SIZE, IMAGE_PRICE, INPUT_PER_TOKEN = "gemini-nano-banana-2.1", "1K", 0.0336, 1.50 / 1e6
TEXT_PER_TOKEN = 7.50 / 1e6
IMAGE_TOKENS = 1120

# The designer's limits (DECISIONS.md). Ask before changing them.
MAX_PER_THEME, MAX_TOTAL, MAX_TRIES = 2.00, 15.00, 3


def ledger():
    return json.loads(LEDGER.read_text(encoding="utf-8")) if LEDGER.exists() else []


def spent(rows, theme=None):
    return sum(r["dollars"] for r in rows if theme in (None, r["theme"]))


def estimate(p, style):
    return IMAGE_PRICE + ((len(p["prompt"]) + len(style)) / 4 + IMAGE_TOKENS * len(p.get("match", []))) * INPUT_PER_TOKEN


def encode(path):
    img = Image.open(path).convert("RGB")
    img.thumbnail((1280, 1280))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    return {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}}


def ask(key, prompt, images, aspect, retries=3):
    """One picture. Tries again when the service is busy, but not when it refuses."""
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}, *map(encode, images)]}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": aspect, "imageSize": SIZE}},
    }).encode()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, body, {"Content-Type": "application/json", "x-goog-api-key": key})
        try:
            with urllib.request.urlopen(req, timeout=180) as res:
                data = json.load(res)
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "replace")
            if e.code in (429, 500, 502, 503, 504) and "free_tier" not in text and attempt < retries:
                time.sleep(15 * (attempt + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}: {text[:400]}") from None
        usage = data.get("usageMetadata", {})
        for c in data.get("candidates", []):
            for part in c.get("content", {}).get("parts", []):
                if part.get("inlineData"):
                    return Image.open(io.BytesIO(base64.b64decode(part["inlineData"]["data"]))).convert("RGB"), usage
        reason = (data.get("candidates") or [{}])[0].get("finishReason") or data.get("promptFeedback")
        raise RuntimeError(f"no picture in the answer ({reason})")


def run(args):
    folder = ART / args.theme
    batch = json.loads((folder / "prompts.json").read_text(encoding="utf-8"))
    style, pictures = batch["style"], batch["pictures"]
    if args.only:
        names = args.only.split(",")
        unknown = set(names) - {p["name"] for p in pictures}
        if unknown:
            raise SystemExit(f"no such picture: {', '.join(sorted(unknown))}")
        pictures = [p for p in pictures if p["name"] in names]
    rows = ledger()
    tries = lambda name: sum(1 for r in rows if (r["theme"], r["name"]) == (args.theme, name))
    for p in pictures:
        print(f"  {p['name']}: try {tries(p['name']) + 1} of {MAX_TRIES}, about ${estimate(p, style):.3f}")
        for m in p.get("match", []):
            if not (folder / f"{m}.jpg").exists():
                raise SystemExit(f"{p['name']} is to match {m}, which has not been chosen yet")
        if tries(p["name"]) >= MAX_TRIES:
            raise SystemExit(f"{p['name']} has had {MAX_TRIES} tries. Ask before making more.")
    cost = sum(estimate(p, style) for p in pictures)
    here, total = spent(rows, args.theme) + cost, spent(rows) + cost
    print(f"{len(pictures)} picture(s): about ${cost:.2f}. After this, ${here:.2f} of ${MAX_PER_THEME:.2f} for {args.theme}, ${total:.2f} of ${MAX_TOTAL:.2f} in all")
    if here > MAX_PER_THEME or total > MAX_TOTAL:
        raise SystemExit("That would pass the limit. Ask first.")
    if args.dry_run:
        return
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise SystemExit("GEMINI_API_KEY is not set")
    raw = ART / "raw" / args.theme
    raw.mkdir(parents=True, exist_ok=True)

    def one(p):
        prompt = f"{p['prompt']}\n\n{style}"
        try:
            return p, *ask(key, prompt, [folder / f"{m}.jpg" for m in p.get("match", [])], p["aspect"]), None
        except Exception as e:  # keep going with the others, and say so at the end
            return p, None, {}, e

    failed = 0
    with ThreadPoolExecutor(max_workers=4) as pool:
        for p, img, usage, err in pool.map(one, pictures):
            if err:
                failed += 1
                print(f"  FAILED {p['name']}: {err}")
                continue
            n = tries(p["name"]) + 1
            extra = max(0, usage.get("totalTokenCount", 0) - usage.get("promptTokenCount", 0) - IMAGE_TOKENS)
            rows.append({"theme": args.theme, "name": p["name"], "try": n, "model": MODEL, "date": datetime.date.today().isoformat(),
                         "dollars": round(IMAGE_PRICE + usage.get("promptTokenCount", 0) * INPUT_PER_TOKEN + extra * TEXT_PER_TOKEN, 4)})
            LEDGER.write_text("[\n" + ",\n".join("  " + json.dumps(r) for r in rows) + "\n]\n", encoding="utf-8", newline="\n")
            img.save(raw / f"{p['name']}-{n}.png")
            print(f"  art/raw/{args.theme}/{p['name']}-{n}.png {img.size[0]}x{img.size[1]}")
    count(None)
    sys.exit(1 if failed else 0)


def count(_):
    rows = ledger()
    for theme in sorted({r["theme"] for r in rows}):
        print(f"{theme}: {sum(r['theme'] == theme for r in rows)} pictures, ${spent(rows, theme):.2f} of ${MAX_PER_THEME:.2f}")
    print(f"in all: ${spent(rows):.2f} of ${MAX_TOTAL:.2f}")


def sheet(args):
    thumbs = []
    for p in args.images:
        img = Image.open(p).convert("RGB")
        thumbs.append((Path(p).stem, img.resize((round(img.width * args.height / img.height), args.height), Image.LANCZOS)))
    lines, x = [[]], 8
    for name, t in thumbs:
        if x + t.width > 1500 and lines[-1]:
            lines.append([])
            x = 8
        lines[-1].append((x, name, t))
        x += t.width + 8
    out = Image.new("RGB", (max(l[-1][0] + l[-1][2].width for l in lines) + 8, len(lines) * (args.height + 28) + 8), "#222")
    draw = ImageDraw.Draw(out)
    for i, line in enumerate(lines):
        for x, name, t in line:
            y = 8 + i * (args.height + 28)
            out.paste(t, (x, y))
            draw.text((x + 2, y + args.height + 3), name, fill="#eee", font_size=15)
    out.save(args.out, quality=88)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(required=True)
    r = sub.add_parser("run"); r.add_argument("theme"); r.add_argument("--only"); r.add_argument("--dry-run", action="store_true"); r.set_defaults(do=run)
    sub.add_parser("count").set_defaults(do=count)
    s = sub.add_parser("sheet"); s.add_argument("out"); s.add_argument("images", nargs="+"); s.add_argument("--height", type=int, default=420); s.set_defaults(do=sheet)
    args = p.parse_args()
    args.do(args)


if __name__ == "__main__":
    main()
