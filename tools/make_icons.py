#!/usr/bin/env python3
"""Generér app-ikoner (PNG) til PWA'en.

Tegner et hvidt stednavns-"pin" på en blå baggrund — helt uden skrifttyper, så
det virker overalt. Køres én gang; output committes i icons/.

    python3 tools/make_icons.py
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ICON_DIR = Path(__file__).resolve().parent.parent / "icons"
TOP = (43, 124, 240)     # #2b7cf0
BOTTOM = (21, 96, 208)   # #1560d0
PIN = (255, 255, 255)
HOLE = (31, 111, 235)    # #1f6feb (matcher theme_color)


def _gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        t = y / max(1, size - 1)
        row = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3))
        for x in range(size):
            px[x, y] = row
    return img


def _draw_pin(img: Image.Image, scale: float) -> None:
    size = img.width
    draw = ImageDraw.Draw(img)
    cx = size / 2
    height = size * scale
    head_r = height * 0.31
    top_y = (size - height) / 2
    head_cy = top_y + head_r

    # Hoved (cirkel)
    draw.ellipse([cx - head_r, head_cy - head_r, cx + head_r, head_cy + head_r], fill=PIN)
    # Spids (trekant ned til bunden af pin'en)
    draw.polygon(
        [(cx - head_r * 0.80, head_cy + head_r * 0.55),
         (cx + head_r * 0.80, head_cy + head_r * 0.55),
         (cx, top_y + height)],
        fill=PIN,
    )
    # Hul i hovedet
    hole_r = head_r * 0.42
    draw.ellipse([cx - hole_r, head_cy - hole_r, cx + hole_r, head_cy + hole_r], fill=HOLE)


def make(name: str, size: int, scale: float) -> None:
    img = _gradient(size)
    _draw_pin(img, scale)
    img.save(ICON_DIR / name)


def main() -> None:
    ICON_DIR.mkdir(exist_ok=True)
    make("icon-192.png", 192, 0.62)
    make("icon-512.png", 512, 0.62)
    make("icon-512-maskable.png", 512, 0.50)  # ekstra luft til maskable safe-zone
    make("apple-touch-icon.png", 180, 0.60)
    print(f"Ikoner skrevet til {ICON_DIR}")


if __name__ == "__main__":
    main()
