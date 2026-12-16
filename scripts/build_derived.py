#!/usr/bin/env python3
"""Rasterise the Genie Payil SVG marks and rebuild every derived brand image.

Run after `python3 scripts/build_brand.py --svg-only`. Uses headless Chrome to
render the SVGs (gradients and all), then rebuilds:

  logo-*.png (+ cream-padded .png/.webp), app-icon-*.png, icon-192/512,
  apple-touch-icon, favicon-32, favicon.ico, lockup-light/dark (.png/.webp),
  og.png/.webp and logo-sheet.png/.webp.

Lockups and the OG image keep their mascot side as is (taken from the current
files) and get a freshly rendered wordmark on the other side, so the kit
mascot crop is never re-processed.
"""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SITE = Path(__file__).resolve().parents[1]
BRAND = SITE / "public/img/brand"
OG_DIR = SITE / "public/img/og"
PUBLIC = SITE / "public"
KIT = Path("/workspace/genielearn/brand-kit")

BLUE = (11, 45, 107)
CREAM = (250, 247, 240)
WHITE = (255, 255, 255)
DEJAVU = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
DEJAVU_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def render(svg: Path, w: int, h: int, scale: float = 2.0) -> Image.Image:
    tmp = Path(tempfile.mkdtemp())
    html = tmp / "r.html"
    out = tmp / "r.png"
    html.write_text(
        f'<html><body style="margin:0;background:transparent">'
        f'<img src="file://{svg.resolve()}" style="display:block;width:{w}px;height:{h}px"></body></html>')
    subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                    f"--window-size={w},{h}", f"--force-device-scale-factor={scale}",
                    "--default-background-color=00000000", f"--screenshot={out}", f"file://{html}"],
                   check=True, capture_output=True)
    im = Image.open(out).convert("RGBA")
    im.load()
    shutil.rmtree(tmp, ignore_errors=True)
    return im


def svg_size(svg: Path) -> tuple[int, int]:
    import re
    m = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg.read_text())
    return round(float(m.group(1))), round(float(m.group(2)))


def on(im: Image.Image, bg) -> Image.Image:
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im)
    return base.convert("RGB")


def save(im: Image.Image, name: str, *, webp: bool = False, dests=(BRAND, KIT)) -> None:
    for d in dests:
        im.save(d / f"{name}.png", "PNG", optimize=True)
        if webp:
            im.convert("RGB").save(d / f"{name}.webp", "WEBP", quality=88, method=6)
    print("saved", name, im.size)


def content_bbox(im: Image.Image) -> tuple[int, int, int, int]:
    a = np.array(im)[:, :, 3]
    ys, xs = np.where(a > 16)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def fit(im: Image.Image, max_w: int, max_h: int) -> Image.Image:
    r = im.copy()
    r.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    return r


def rounded(card: Image.Image, outside, radius: int = 56) -> Image.Image:
    W, H = card.size
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius=radius, fill=255)
    out = Image.new("RGB", (W, H), outside)
    out.paste(card, mask=mask)
    return out


def lockup(old: Path, wordmark: Image.Image, *, dark: bool) -> Image.Image:
    """Keep the mascot half of the existing lockup; redraw the wordmark half."""
    card = Image.open(old).convert("RGB")
    W, H = card.size  # 1600 x 740
    bg = BLUE if dark else WHITE
    ImageDraw.Draw(card).rectangle((730, 0, W, H), fill=bg)
    wm = wordmark.crop(content_bbox(wordmark))
    wm = fit(wm, 800, H - 56)
    x = 730 + (W - 730 - wm.width) // 2
    y = (H - wm.height) // 2
    rgba = card.convert("RGBA")
    rgba.alpha_composite(wm, (x, y))
    return rounded(rgba.convert("RGB"), BLUE if dark else CREAM)


def og_image(old: Path, primary: Image.Image) -> Image.Image:
    og = Image.open(old).convert("RGB")
    ImageDraw.Draw(og).rectangle((30, 0, 660, 586), fill=CREAM)
    wm = primary.crop(content_bbox(primary))
    wm = fit(wm, 420, 420)
    rgba = og.convert("RGBA")
    rgba.alpha_composite(wm, (80 + (420 - wm.width) // 2, 70 + (450 - wm.height) // 2))
    return rgba.convert("RGB")


def sheet(m: dict[str, Image.Image]) -> Image.Image:
    W, H = 1600, 1200
    s = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(s)
    title = ImageFont.truetype(DEJAVU_B, 30)
    cap = ImageFont.truetype(DEJAVU, 16)
    d.text((48, 30), "Genie Payil  —  brand marks", fill=BLUE, font=title)

    def place(im, box, bg=None):
        x0, y0, x1, y1 = box
        r = fit(im, x1 - x0, y1 - y0)
        px, py = x0 + (x1 - x0 - r.width) // 2, y0 + (y1 - y0 - r.height) // 2
        if r.mode == "RGBA":
            s.paste(r, (px, py), r)
        else:
            s.paste(r, (px, py))

    place(m["logo-primary"], (80, 92, 480, 470))
    d.text((48, 500), "Primary wordmark", fill=BLUE, font=cap)
    place(m["logo-tagline"], (580, 92, 980, 480))
    d.text((560, 500), "With tagline  ·  Learn • Practice • Excel", fill=BLUE, font=cap)
    d.rectangle((1080, 89, 1520, 489), fill=BLUE)
    place(m["logo-dark"], (1110, 105, 1490, 475))
    d.text((1080, 500), "On dark  ·  Payil in gold", fill=BLUE, font=cap)

    place(m["lockup-dark"], (39, 539, 559, 781))
    d.text((48, 800), "Lockup on dark, with mascot", fill=BLUE, font=cap)
    place(m["lockup-light"], (580, 539, 1100, 781))
    d.text((580, 800), "Lockup on light, with mascot", fill=BLUE, font=cap)
    place(m["app-icon-blue"], (1139, 550, 1339, 750))
    place(m["app-icon-cream"], (1359, 550, 1559, 750))
    d.text((1139, 800), "App icons  (blue / cream)", fill=BLUE, font=cap)

    place(Image.open(KIT / "mascot.png").convert("RGBA"), (39, 844, 266, 1078))
    d.text((48, 1089), "Mascot (from kit)", fill=BLUE, font=cap)
    place(Image.open(KIT / "temple.png").convert("RGB"), (300, 852, 492, 1078))
    d.text((300, 1089), "Gopuram (from kit)", fill=BLUE, font=cap)
    place(Image.open(KIT / "scroll-banner.png").convert("RGB"), (559, 870, 1262, 1050))
    d.text((559, 1089), "Scroll banner (from kit)", fill=BLUE, font=cap)

    d.rectangle((0, 1152, W, H), fill=BLUE)
    d.text((48, 1166), "Learn  •  Practice  •  Excel      Heritage-inspired. Global learning.      Built for a brighter future.",
           fill=CREAM, font=cap)
    return s


def main() -> None:
    marks: dict[str, Image.Image] = {}
    for name in ("logo-primary", "logo-tagline", "logo-dark", "logo-dark-mark"):
        svg = BRAND / f"{name}.svg"
        w, h = svg_size(svg)
        im = render(svg, w, h, 2)
        marks[name] = im
        if name.startswith("logo-dark"):
            save(on(im, BLUE), name)
        else:
            save(im, name)
            pad = Image.new("RGB", (im.width + 96, im.height + 96), CREAM)
            pad.paste(on(im, CREAM), (48, 48))
            save(pad, f"{name}-cream", webp=True)

    for v in ("blue", "cream"):
        im = render(BRAND / f"app-icon-{v}.svg", 512, 512, 2)
        marks[f"app-icon-{v}"] = im
        save(im, f"app-icon-{v}")

    big = render(BRAND / "app-icon-blue.svg", 512, 512, 2)
    sizes = {"icon-512": 512, "icon-192": 192, "apple-touch-icon": 180, "favicon-32": 32}
    for name, px in sizes.items():
        im = big.resize((px, px), Image.Resampling.LANCZOS)
        save(im, name, dests=(BRAND, KIT, PUBLIC))
    ico = big.resize((48, 48), Image.Resampling.LANCZOS)
    for d in (KIT, PUBLIC):
        ico.save(d / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

    marks["lockup-light"] = lockup(KIT / "lockup-light.png", marks["logo-tagline"], dark=False)
    marks["lockup-dark"] = lockup(KIT / "lockup-dark.png", marks["logo-dark"], dark=True)
    save(marks["lockup-light"], "lockup-light", webp=True)
    save(marks["lockup-dark"], "lockup-dark", webp=True)

    og = og_image(OG_DIR / "og.png", marks["logo-primary"])
    og.save(OG_DIR / "og.png", "PNG", optimize=True)
    og.save(OG_DIR / "og.webp", "WEBP", quality=88, method=6)
    og.save(KIT / "og.png", "PNG", optimize=True)
    print("saved og", og.size)

    sh = sheet(marks)
    save(sh, "logo-sheet", webp=True)
    sh.save(SITE / "screens/logo-sheet.png", "PNG", optimize=True)


if __name__ == "__main__":
    main()
