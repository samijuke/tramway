#!/usr/bin/env python3
"""Generates the tramway icon set.

Original artwork — a front-on tram with its trolley pole. Each size is drawn
at its own scale rather than downsampled from one master, and the small sizes
carry fewer, larger features: at 16 px the pole and the window are all that
survive, so those are what the drawing keeps.

    python3 build/icon.py     # → build/appicon.png, build/winres/icon.ico
"""
from pathlib import Path
from PIL import Image, ImageDraw

TOP, BOT = (108, 140, 255), (166, 120, 255)   # brand gradient
INK, WHITE = (13, 13, 19), (255, 255, 255)

HERE = Path(__file__).resolve().parent


def tile(W: int) -> Image.Image:
    grad = Image.new("RGB", (1, W))
    gd = ImageDraw.Draw(grad)
    for y in range(W):
        t = y / max(1, W - 1)
        gd.point((0, y), fill=tuple(int(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3)))
    grad = grad.resize((W, W))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.225), fill=255)
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)
    return img


def draw(size: int, ss: int = 8) -> Image.Image:
    W = size * ss
    img = tile(W)
    d = ImageDraw.Draw(img)
    u = W / 100.0
    lights = size >= 20        # two round headlights instead of a bar
    full = size >= 32          # wheels, finer proportions

    if full:
        d.line([(50 * u, 24 * u), (76 * u, 8 * u)], fill=WHITE, width=int(2.8 * u))
        d.ellipse([73 * u, 4.5 * u, 81 * u, 12.5 * u], fill=WHITE)
        d.rounded_rectangle([22 * u, 20 * u, 78 * u, 80 * u], radius=15 * u, fill=WHITE)
        d.rounded_rectangle([29.5 * u, 29 * u, 70.5 * u, 51 * u], radius=6.5 * u, fill=INK)
        r = 5.2 * u
        for cx in (36 * u, 64 * u):
            d.ellipse([cx - r, 61 * u - r, cx + r, 61 * u + r], fill=INK)
        d.rounded_rectangle([27 * u, 70 * u, 73 * u, 76.5 * u], radius=3.2 * u, fill=INK)
        for cx in (38 * u, 62 * u):
            d.ellipse([cx - 4.8 * u, 76 * u, cx + 4.8 * u, 86 * u], fill=WHITE)
    else:
        # thicker pole: a diagonal is the one tram cue that survives 16 px
        d.line([(50 * u, 26 * u), (78 * u, 7 * u)], fill=WHITE, width=int(4.2 * u))
        d.ellipse([74 * u, 3 * u, 84 * u, 13 * u], fill=WHITE)
        d.rounded_rectangle([21 * u, 24 * u, 79 * u, 84 * u], radius=15 * u, fill=WHITE)
        d.rounded_rectangle([29 * u, 33 * u, 71 * u, 56 * u], radius=6 * u, fill=INK)
        if lights:
            r = 6.5 * u
            for cx in (37 * u, 63 * u):
                d.ellipse([cx - r, 70 * u - r, cx + r, 70 * u + r], fill=INK)
        else:
            d.rounded_rectangle([29 * u, 66 * u, 71 * u, 76 * u], radius=5 * u, fill=INK)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    sizes = [16, 20, 24, 32, 48, 64, 128, 256]
    frames = [draw(s, 16 if s <= 32 else 8) for s in sizes]

    (HERE / "winres").mkdir(parents=True, exist_ok=True)
    # append_images keeps every hand-tuned frame instead of letting Pillow
    # rescale one image into all of them
    frames[-1].save(HERE / "winres" / "icon.ico", format="ICO",
                    sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    draw(1024, 2).save(HERE / "appicon.png")
    print(f"icon.ico ({len(sizes)} tailles) + appicon.png")


if __name__ == "__main__":
    main()
