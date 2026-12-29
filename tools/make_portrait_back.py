# tools/make_portrait_back.py
"""Draw the back of the hero portrait: his half-face logo mirrored into a whole.

Run from the repository root:  python tools/make_portrait_back.py

White is baked in rather than left transparent: the drawing's cloth is white
too, and the coin has to be opaque or the photograph shows through it.
"""
from pathlib import Path

from PIL import Image, ImageOps

BRAND = Path(__file__).resolve().parent.parent / "assets" / "brand"
SIZE = 480      # the coin is at most 176 CSS px, so this covers 2.7x screens
CUT_TRIM = 6    # soft pixels along the cut edge that would show as a seam
FACE_HEIGHT = 0.90
TOP = 0.055     # leaves the crown clear of the circle; the shoulders crop


def main():
    half = Image.open(BRAND / "logo-icon.png").convert("RGBA")
    half = half.crop(half.getbbox())
    half = half.crop((0, 0, half.width - CUT_TRIM, half.height))
    face = Image.new("RGBA", (half.width * 2, half.height))
    face.paste(half, (0, 0))
    face.paste(ImageOps.mirror(half), (half.width, 0))

    height = round(SIZE * FACE_HEIGHT)
    face = face.resize((round(face.width * height / face.height), height), Image.LANCZOS)
    coin = Image.new("RGBA", (SIZE, SIZE), "white")
    coin.alpha_composite(face, ((SIZE - face.width) // 2, round(SIZE * TOP)))
    out = BRAND / "portrait-back.webp"
    coin.convert("RGB").save(out, quality=88, method=6)
    print(f"wrote {out.name}  {out.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
