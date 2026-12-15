#!/usr/bin/env python3
"""Build Genie Payil brand assets from Anthony's kit image + Playfair Display (OFL).

Outputs to site/public/img/brand, site/public/img/heritage, and /workspace/genielearn/brand-kit.
"""
from __future__ import annotations

import math
import sys
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen

KIT = Path("/tmp/brand-kit-v2.png")
if not KIT.exists():
    KIT = Path("/home/box/agent-data/agents/5c5a5097-45cf-41f5-9b66-1ed232d912be/attachments/c43891bf74a98ea3f6fe5e2f03b05d3c1c15f56fb4b9bc450df7e988863fdffc.png")

SITE_BRAND = Path("/workspace/genielearn/site/public/img/brand")
SITE_HERITAGE = Path("/workspace/genielearn/site/public/img/heritage")
SITE_OG = Path("/workspace/genielearn/site/public/img/og")
SITE_PUBLIC = Path("/workspace/genielearn/site/public")
KIT_OUT = Path("/workspace/genielearn/brand-kit")

BLUE = "#0B2D6B"
MAROON = "#B22222"
GOLD = "#F4B400"
GOLD_DEEP = "#C49200"
GOLD_DARK = "#A67C00"
CREAM = "#FAF7F0"
CREAM_RGB = (250, 247, 240)
WHITE = "#FFFFFF"

PLAYFAIR = "/usr/share/fonts/truetype/sand-box/google/Playfair Display/PlayfairDisplay-VariableFont_wght.ttf"
PLAYFAIR_ITALIC = "/usr/share/fonts/truetype/sand-box/google/Playfair Display/PlayfairDisplay-Italic-VariableFont_wght.ttf"


def inst(path: str, weight: float, italic: bool = False) -> TTFont:
    font = TTFont(path)
    return instantiateVariableFont(font, {"wght": weight}, overlap=True)


def glyph_path(font: TTFont, ch: str, size: float, x: float, y_baseline: float) -> tuple[str, float]:
    """Return SVG path for a character, and the advance width in the same units as size."""
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()
    units = font["head"].unitsPerEm
    scale = size / units
    name = cmap[ord(ch)]
    glyph = glyph_set[name]
    pen = SVGPathPen(glyph_set)
    # Font y-up to SVG y-down: scale(s, -s), then translate to (x, y_baseline)
    t = Transform(scale, 0, 0, -scale, x, y_baseline)
    tp = TransformPen(pen, t)
    glyph.draw(tp)
    advance = glyph.width * scale
    return pen.getCommands(), advance


def text_paths(font: TTFont, text: str, size: float, x: float, y_baseline: float, fill: str, letter_spacing: float = 0.0) -> tuple[str, float]:
    parts = []
    cursor = x
    for ch in text:
        if ch == " ":
            cursor += size * 0.3 + letter_spacing
            continue
        d, adv = glyph_path(font, ch, size, cursor, y_baseline)
        parts.append(f'<path fill="{fill}" d="{d}"/>')
        cursor += adv + letter_spacing
    return "\n".join(parts), cursor - x


def four_point_star(cx: float, cy: float, r_long: float, r_short: float, fill: str) -> str:
    """Four-point star with concave (curved) sides, like the kit's sparkle."""
    a, b = r_long, r_short * 2.4  # vertical / horizontal reach
    k = r_long * 0.13             # pinch toward the centre
    return (f'<path fill="{fill}" d="M {cx:.2f},{cy - a:.2f} '
            f'Q {cx + k:.2f},{cy - k:.2f} {cx + b:.2f},{cy:.2f} '
            f'Q {cx + k:.2f},{cy + k:.2f} {cx:.2f},{cy + a * 0.92:.2f} '
            f'Q {cx - k:.2f},{cy + k:.2f} {cx - b:.2f},{cy:.2f} '
            f'Q {cx - k:.2f},{cy - k:.2f} {cx:.2f},{cy - a:.2f} Z"/>')


_BOOK_SEQ = [0]


def book_defs(uid: str, *, dark: bool = False) -> str:
    """Gradients for the two page layers (bright inner leaves, deeper outer leaves)."""
    shade = "#7A1F12" if not dark else "#6B1A10"
    return f'''<defs>
    <linearGradient id="{uid}-in" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFD24A"/><stop offset="1" stop-color="#F4B400"/>
    </linearGradient>
    <linearGradient id="{uid}-outL" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#C2620C"/><stop offset="0.3" stop-color="#DA7D0D"/>
      <stop offset="0.65" stop-color="#E48C0E"/><stop offset="1" stop-color="#EC9B0E"/>
    </linearGradient>
    <linearGradient id="{uid}-outR" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="#C2620C"/><stop offset="0.3" stop-color="#DA7D0D"/>
      <stop offset="0.65" stop-color="#E48C0E"/><stop offset="1" stop-color="#EC9B0E"/>
    </linearGradient>
    <linearGradient id="{uid}-sh" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="{shade}"/><stop offset="0.55" stop-color="{shade}" stop-opacity="0.85"/>
      <stop offset="1" stop-color="{shade}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="{uid}-shR" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="{shade}"/><stop offset="0.55" stop-color="{shade}" stop-opacity="0.85"/>
      <stop offset="1" stop-color="{shade}" stop-opacity="0"/>
    </linearGradient>
  </defs>'''


def book_and_star(cx: float, spine_y: float, width: float, *, dark: bool = False, star: bool = True,
                  star_dx: float = 0.0, star_dy: float = 0.0, star_scale: float = 1.0) -> str:
    """Open book seen from the front, traced from Anthony's brand kit.

    Two layers of curved leaves on each side: the outer leaves are wide, deep
    orange-gold crescents (maroon shading at the tips) that rise from low outer
    tips, crest, then sweep down into a V at the spine; the inner leaves are
    smaller, bright-gold crescents that arc up and curl in toward the spine.
    A concave four-point star sits in the V above the spine.
    (cx, spine_y) is the bottom point of the V; total height is ~0.34 x width.
    """
    _BOOK_SEQ[0] += 1
    uid = f"gpb{_BOOK_SEQ[0]}"
    w = width

    def P(x: float, y: float) -> str:
        return f"{cx + x * w:.1f},{spine_y + y * w:.1f}"

    def mirror(d_pts):
        return [(-x, y) for x, y in d_pts]

    # Outer leaf (left), normalised to width; y negative is up.
    outer = [(-0.495, -0.062),            # outer tip
             (-0.40, -0.195), (-0.16, -0.245), (-0.012, -0.048),   # top edge to spine
             (0.0, 0.0),                   # spine point
             (-0.085, -0.115), (-0.33, -0.160), (-0.495, -0.062)]  # underside back to tip
    inner = [(-0.336, -0.207),
             (-0.25, -0.266), (-0.085, -0.272), (-0.013, -0.100),
             (-0.068, -0.188), (-0.20, -0.230), (-0.336, -0.207)]

    def bez(p0, p1, p2, p3, t):
        u = 1 - t
        return (u**3 * p0[0] + 3 * u*u*t * p1[0] + 3 * u*t*t * p2[0] + t**3 * p3[0],
                u**3 * p0[1] + 3 * u*u*t * p1[1] + 3 * u*t*t * p2[1] + t**3 * p3[1])

    def shadow(pts):
        """Maroon shading on the underside of an outer leaf, near the tip (page depth)."""
        t0, c1, c2, e, s, b1, b2, t2 = pts
        n = 28
        lower, upper = [], []
        for k in range(n + 1):
            t = 0.62 * k / n                       # from the tip toward the spine
            top = bez(t0, c1, c2, e, t)
            bot = bez(t2, b2, b1, s, t)            # underside, reversed so t=0 is the tip
            f = 0.55 * math.sin(math.pi * min(1.0, k / n * 1.15)) ** 0.6 if k else 0.0
            lower.append(bot)
            upper.append((bot[0] + (top[0] - bot[0]) * f, bot[1] + (top[1] - bot[1]) * f))
        ring = lower + upper[::-1]
        return "M " + " L ".join(P(x, y) for x, y in ring) + " Z"

    def outer_path(pts, fill):
        t, c1, c2, e, s, b1, b2, t2 = pts
        return (f'<path fill="{fill}" d="M {P(*t)} C {P(*c1)} {P(*c2)} {P(*e)} '
                f'L {P(*s)} C {P(*b1)} {P(*b2)} {P(*t2)} Z"/>')

    def inner_path(pts, fill):
        t, c1, c2, e, b1, b2, t2 = pts
        return (f'<path fill="{fill}" d="M {P(*t)} C {P(*c1)} {P(*c2)} {P(*e)} '
                f'C {P(*b1)} {P(*b2)} {P(*t2)} Z"/>')

    parts = [book_defs(uid, dark=dark),
             outer_path(outer, f"url(#{uid}-outL)"),
             outer_path(mirror(outer), f"url(#{uid}-outR)"),
             f'<path fill="url(#{uid}-sh)" d="{shadow(outer)}"/>',
             f'<path fill="url(#{uid}-shR)" d="{shadow(mirror(outer))}"/>',
             inner_path(inner, f"url(#{uid}-in)"),
             inner_path(mirror(inner), f"url(#{uid}-in)")]
    if star:
        s = star_scale
        parts.append(four_point_star(cx + star_dx * w, spine_y + (-0.252 + star_dy) * w,
                                     0.090 * w * s, 0.032 * w * s, GOLD))
    return "\n".join(parts)


def underline_swoosh(x1: float, x2: float, y: float, fill: str = GOLD) -> str:
    mid = (x1 + x2) / 2
    thickness = 10
    return f'''<path fill="{fill}" d="
        M {x1:.1f},{y:.1f}
        C {mid - (x2-x1)*0.15:.1f},{y + 6:.1f}
          {mid + (x2-x1)*0.05:.1f},{y + 8:.1f}
          {x2:.1f},{y - 4:.1f}
        C {mid + (x2-x1)*0.08:.1f},{y + 8 + thickness:.1f}
          {mid - (x2-x1)*0.12:.1f},{y + 6 + thickness:.1f}
          {x1:.1f},{y + 3:.1f}
        Z"/>'''


def svg_wrap(view_w: float, view_h: float, body: str, label: str, bg: str | None = None) -> str:
    bg_el = f'<rect width="100%" height="100%" fill="{bg}"/>' if bg else ""
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {view_w:.0f} {view_h:.0f}" role="img" aria-label="{label}">
  <title>{label}</title>
  {bg_el}
  {body}
</svg>
'''


def primary_wordmark(font_black: TTFont, font_italic: TTFont, *, dark: bool = False, tagline: bool = False) -> tuple[str, tuple[int, int]]:
    genie_fill = WHITE if dark else BLUE
    payil_fill = GOLD if dark else MAROON
    tag_fill = "#F3E6C4" if dark else BLUE
    tm_fill = GOLD if dark else BLUE

    # Layout: book, Genie, Payil+tm, underline, optional tagline
    size_g = 180
    size_p = 180
    # Measure
    _, gw = text_paths(font_black, "Genie", size_g, 0, 0, genie_fill, letter_spacing=-1.5)
    _, pw = text_paths(font_black, "Payil", size_p, 0, 0, payil_fill, letter_spacing=-1.5)
    text_w = max(gw, pw)
    left = 40
    # Center the shorter word under/over the longer
    gx = left + (text_w - gw) / 2
    px = left + (text_w - pw) / 2
    # Book sits over Genie
    book_cx = left + text_w / 2
    book_spine_y = 113  # V of the book sits just above the cap line of "Genie"
    genie_y = 250
    payil_y = 400
    genie, _ = text_paths(font_black, "Genie", size_g, gx, genie_y, genie_fill, letter_spacing=-1.5)
    payil, _ = text_paths(font_black, "Payil", size_p, px, payil_y, payil_fill, letter_spacing=-1.5)
    tm, _ = text_paths(font_black, "™", 32, px + pw + 4, payil_y - 118, tm_fill)
    swoosh = underline_swoosh(px + 8, px + pw - 4, 428)
    body = book_and_star(book_cx, book_spine_y, text_w * 0.62, dark=dark) + "\n" + genie + "\n" + payil + "\n" + tm + "\n" + swoosh
    height = 480
    width = left * 2 + text_w + 50  # room for ™
    if tagline:
        size_t = 36
        tag, tw = text_paths(font_italic, "Learn  Practice  Excel", size_t, 0, 0, tag_fill)
        # We'll place bullets as gold circles instead of odd spacing — manual
        words = ["Learn", "Practice", "Excel"]
        parts = []
        # measure words
        widths = []
        for w in words:
            _, ww = text_paths(font_italic, w, size_t, 0, 0, tag_fill)
            widths.append(ww)
        gap = 22
        bullet_r = 4.5
        total = sum(widths) + gap * 4 + bullet_r * 4
        tx = (width - total) / 2
        ty = 510
        for i, w in enumerate(words):
            chunk, ww = text_paths(font_italic, w, size_t, tx, ty, tag_fill)
            parts.append(chunk)
            tx += ww
            if i < 2:
                tx += gap
                parts.append(f'<circle cx="{tx + bullet_r:.1f}" cy="{ty - size_t * 0.28:.1f}" r="{bullet_r}" fill="{GOLD}"/>')
                tx += bullet_r * 2 + gap
        body += "\n" + "\n".join(parts)
        height = 555

    bg = BLUE if dark else None
    label = "Genie Payil" + (" on dark" if dark else "")
    if tagline:
        label += " — Learn, Practice, Excel"
    return svg_wrap(width, height, body, label, bg=bg), (int(width), int(height))


def app_icon_svg(font_black: TTFont, variant: str) -> str:
    """Serif G, gold open book, four-point star, rounded square."""
    if variant == "blue":
        bg, gfill = BLUE, WHITE
    else:
        bg, gfill = CREAM, MAROON
    # G
    size = 356
    _, gw = text_paths(font_black, "G", size, 0, 0, gfill)
    gx = (512 - gw) / 2
    gy = 350
    g_path, _ = text_paths(font_black, "G", size, gx, gy, gfill)
    book = book_and_star(256, 478, 452, dark=(variant == 'blue'), star=False)
    star = four_point_star(348, 50, 32, 11, GOLD)
    # rounded square clip via rect
    body = f'''
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="{'#16408a' if variant=='blue' else CREAM}"/>
        <stop offset="100%" stop-color="{'#071E4A' if variant=='blue' else '#F3EEE3'}"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="102" fill="url(#bg)"/>
    {g_path}
    {book}
    {star}
    '''
    return svg_wrap(512, 512, body, f"Genie Payil app icon ({variant})", bg=None)


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print("wrote", path, "bytes", path.stat().st_size)


def upscale(im: Image.Image, factor: float = 2.0) -> Image.Image:
    w, h = im.size
    big = im.resize((int(w * factor), int(h * factor)), Image.Resampling.LANCZOS)
    return big.filter(ImageFilter.UnsharpMask(radius=1.3, percent=110, threshold=2))


def blend_to_cream(im: Image.Image, tol: int = 22) -> Image.Image:
    """Snap near-background pixels to exact Wisdom Cream."""
    a = np.array(im.convert("RGB"))
    # kit bg is slightly peach (~254,247,239)
    refs = [np.array([254, 247, 239]), np.array([255, 249, 242]), np.array([252, 243, 234]), np.array(CREAM_RGB)]
    mask = np.zeros(a.shape[:2], dtype=bool)
    for ref in refs:
        mask |= np.all(np.abs(a.astype(int) - ref) <= tol, axis=-1)
    # also very pale almost-white
    mask |= (a.min(axis=-1) > 242) & (a.max(axis=-1) - a.min(axis=-1) < 18)
    a[mask] = CREAM_RGB
    return Image.fromarray(a)


def save_both(im: Image.Image, stem: str, also_webp: bool = True) -> None:
    for dest in (SITE_BRAND, KIT_OUT):
        dest.mkdir(parents=True, exist_ok=True)
        png = dest / f"{stem}.png"
        im.save(png, "PNG", optimize=True)
        if also_webp:
            im.convert("RGB").save(dest / f"{stem}.webp", "WEBP", quality=88, method=6)
    print("saved", stem, im.size)


def save_heritage(im: Image.Image, stem: str) -> None:
    for dest in (SITE_HERITAGE, KIT_OUT):
        dest.mkdir(parents=True, exist_ok=True)
        im.save(dest / f"{stem}.png", "PNG", optimize=True)
        im.convert("RGB").save(dest / f"{stem}.webp", "WEBP", quality=88, method=6)
    print("heritage", stem, im.size)


def copy_svg(path: Path) -> None:
    dest = KIT_OUT / path.name
    shutil.copy2(path, dest)


def render_svg_png(svg_path: Path, png_path: Path, width: int) -> None:
    """Rasterise via font-free cairosvg if present, else skip (Chrome later)."""
    try:
        import cairosvg  # type: ignore
        cairosvg.svg2png(url=str(svg_path), write_to=str(png_path), output_width=width)
    except Exception:
        pass


def process_kit_crops(kit_im: Image.Image) -> dict[str, Image.Image]:
    out: dict[str, Image.Image] = {}

    # Mascot, drop navy sliver from the neighbouring G
    mascot = kit_im.crop((0, 15, 478, 535))
    ma = np.array(mascot)
    xs = np.broadcast_to(np.arange(ma.shape[1]), ma.shape[:2])
    is_navy = (ma[:, :, 0] < 90) & (ma[:, :, 2] > ma[:, :, 0] + 20) & (ma[:, :, 2] > 50) & (xs > 400)
    dil = is_navy.copy()
    dil[1:, :] |= is_navy[:-1, :]
    dil[:-1, :] |= is_navy[1:, :]
    dil[:, 1:] |= is_navy[:, :-1]
    dil[:, :-1] |= is_navy[:, 1:]
    ma[dil] = (254, 247, 239)
    mascot = blend_to_cream(Image.fromarray(ma), tol=18)
    mascot = upscale(mascot, 2.0)
    out["mascot"] = mascot

    # Temple + palms, cut before the heritage card, trim leftover letter
    temple = kit_im.crop((985, 148, 1210, 412))
    ta = np.array(temple)
    # leftover "Excel" ink is dark blue
    leftover = (ta[:, :, 0] < 80) & (ta[:, :, 2] > ta[:, :, 0] + 20)
    ta[leftover] = CREAM_RGB
    temple = blend_to_cream(Image.fromarray(ta), tol=20)
    temple = upscale(temple, 2.5)
    out["temple"] = temple

    # Heritage card (source only — contains a slogan we will not use on the site)
    heritage_src = kit_im.crop((1206, 34, 1518, 537))
    out["heritage-card-source"] = heritage_src  # archived, not for public slogan use

    # Dancer + globe only (no slogan text)
    # heritage-src is 312 x 503; dancer starts below the gold rule
    hs = heritage_src
    dancer = hs.crop((0, 230, hs.width, hs.height))
    out["dancer-globe"] = upscale(dancer, 2.5)

    # Scroll banner with Tamil line + small temple (no typography legend)
    scroll = blend_to_cream(kit_im.crop((869, 855, 1535, 1012)), tol=18)
    scroll = upscale(scroll, 2.5)
    out["scroll-banner"] = scroll

    # Kit lockups (lower-res, kept as source reference)
    out["lockup-dark-kit"] = upscale(kit_im.crop((20, 560, 400, 776)), 3.0)
    out["lockup-light-kit"] = upscale(kit_im.crop((437, 560, 816, 776)), 3.0)
    out["icon-blue-kit"] = upscale(kit_im.crop((835, 576, 1019, 771)), 3.0)
    out["icon-cream-kit"] = upscale(kit_im.crop((1048, 576, 1233, 771)), 3.0)

    return out


def compose_lockup(mascot: Image.Image, wordmark_png: Image.Image, *, dark: bool) -> Image.Image:
    """High-res lockup: mascot bust + crisp wordmark on a rounded card."""
    W, H = 1600, 720
    bg = (11, 45, 107) if dark else (255, 255, 255)
    card = Image.new("RGB", (W, H), bg)
    # bust: tighter crop of the (already 2x) mascot — head, shoulders, book
    mw, mh = mascot.size
    # mascot is ~956x1040 after 2x from 478x520
    bust = mascot.crop((int(mw * 0.12), int(mh * 0.02), int(mw * 0.98), int(mh * 0.92)))
    bust = bust.resize((640, int(640 * bust.height / bust.width)), Image.Resampling.LANCZOS)
    # If light, keep cream; if dark, we need transparency around the figure.
    # For dark, do a soft cream-key so the blue card shows around the child.
    if dark:
        ba = np.array(bust.convert("RGBA"))
        rgb = ba[:, :, :3].astype(int)
        cream = np.array(CREAM_RGB)
        dist = np.abs(rgb - cream).sum(axis=-1)
        # Fully transparent if very close to cream; fade a little
        alpha = np.clip((dist - 18) * 8, 0, 255).astype(np.uint8)
        ba[:, :, 3] = alpha
        bust_t = Image.fromarray(ba)
        card_rgba = card.convert("RGBA")
        card_rgba.paste(bust_t, (20, H - bust_t.height + 10), bust_t)
        card = card_rgba.convert("RGB")
    else:
        card.paste(bust, (20, H - bust.height + 10))

    # wordmark on the right, scaled to fit
    wm = wordmark_png.convert("RGBA")
    # If wordmark has no alpha, make near-bg transparent
    wa = np.array(wm)
    if wa.shape[2] == 4:
        pass
    target_w = 860
    wm = wm.resize((target_w, int(target_w * wm.height / wm.width)), Image.Resampling.LANCZOS)
    wx = 700
    wy = (H - wm.height) // 2
    if wm.mode != "RGBA":
        wm = wm.convert("RGBA")
    # key the cream/white background of the wordmark
    wa = np.array(wm)
    rgb = wa[:, :, :3].astype(int)
    if dark:
        # wordmark rendered on blue already — paste directly
        card.paste(wm.convert("RGB"), (wx, wy))
    else:
        dist = np.abs(rgb - np.array(CREAM_RGB)).sum(axis=-1)
        dist2 = np.abs(rgb - np.array([255, 255, 255])).sum(axis=-1)
        alpha = np.clip((np.minimum(dist, dist2) - 12) * 12, 0, 255).astype(np.uint8)
        wa[:, :, 3] = np.maximum(wa[:, :, 3], alpha) if False else alpha
        tmp = Image.fromarray(wa)
        card_rgba = card.convert("RGBA")
        card_rgba.paste(tmp, (wx, wy), tmp)
        card = card_rgba.convert("RGB")

    # rounded mask
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius=56, fill=255)
    rounded = Image.new("RGB", (W, H), CREAM_RGB if not dark else (11, 45, 107))
    rounded.paste(card, mask=mask)
    # For light card, fill outside with cream already; add a subtle cream "page" look
    return rounded


def build_og(mascot: Image.Image, logo: Image.Image) -> Image.Image:
    W, H = 1200, 630
    og = Image.new("RGB", (W, H), CREAM_RGB)
    d = ImageDraw.Draw(og)
    d.rectangle((0, 0, 16, H), fill=(11, 45, 107))
    d.rectangle((16, 0, 24, H), fill=(244, 180, 0))
    # logo left
    lw = 520
    logo_r = logo.resize((lw, int(lw * logo.height / logo.width)), Image.Resampling.LANCZOS)
    # key cream
    la = np.array(logo_r.convert("RGBA"))
    dist = np.abs(la[:, :, :3].astype(int) - np.array(CREAM_RGB)).sum(axis=-1)
    la[:, :, 3] = np.clip((dist - 10) * 12, 0, 255).astype(np.uint8)
    og_rgba = og.convert("RGBA")
    og_rgba.paste(Image.fromarray(la), (70, 80), Image.fromarray(la))
    # mascot right
    m = mascot.resize((520, int(520 * mascot.height / mascot.width)), Image.Resampling.LANCZOS)
    mx = 700
    my = 40
    og_rgba.paste(m, (mx, my))
    og = og_rgba.convert("RGB")
    d = ImageDraw.Draw(og)
    d.rectangle((0, 588, W, H), fill=(11, 45, 107))
    try:
        font = ImageFont.truetype(PLAYFAIR_ITALIC, 22)
        # can't easily set italic variation via this path — use regular
    except Exception:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
    # Use instantiated italic if possible later; DejaVu for the bar is ok as fallback
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
    d.text((70, 602), "Learn  •  Practice  •  Excel      Built for a brighter future", fill=CREAM_RGB, font=font)
    return og


def logo_sheet(assets: dict[str, Image.Image], svgs: dict[str, Image.Image]) -> Image.Image:
    """A kit-style sheet of lockups and icons on cream."""
    W, H = 1600, 1100
    sheet = Image.new("RGB", (W, H), CREAM_RGB)
    d = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 28)
    cap_font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
    d.text((48, 28), "Genie Payil  —  brand marks", fill=(11, 45, 107), font=title_font)

    def place(im: Image.Image, xy, max_w, max_h):
        r = im.copy()
        r.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
        sheet.paste(r, xy)
        return r.size

    # Primary wordmark
    place(svgs["logo-primary"], (48, 80), 520, 420)
    d.text((48, 500), "Primary wordmark", fill=(11, 45, 107), font=cap_font)
    # Wordmark + tagline
    if "logo-tagline" in svgs:
        place(svgs["logo-tagline"], (600, 80), 500, 420)
        d.text((600, 500), "With tagline", fill=(11, 45, 107), font=cap_font)
    # Dark wordmark
    if "logo-dark" in svgs:
        place(svgs["logo-dark"], (1120, 80), 420, 420)
        d.text((1120, 500), "On dark (Payil in gold)", fill=(11, 45, 107), font=cap_font)

    # Lockups
    y = 540
    place(assets["lockup-dark"], (48, y), 520, 240)
    d.text((48, y + 250), "Lockup on dark, with mascot", fill=(11, 45, 107), font=cap_font)
    place(assets["lockup-light"], (600, y), 520, 240)
    d.text((600, y + 250), "Lockup on light, with mascot", fill=(11, 45, 107), font=cap_font)
    place(assets["app-icon-blue"], (1160, y), 220, 220)
    place(assets["app-icon-cream"], (1380, y), 220, 220)
    d.text((1160, y + 250), "App icons  (blue / cream)", fill=(11, 45, 107), font=cap_font)

    d.rectangle((0, H - 48, W, H), fill=(11, 45, 107))
    d.text((48, H - 34), "Learn  •  Practice  •  Excel      Heritage-inspired. Global learning.", fill=CREAM_RGB, font=cap_font)
    return sheet


def main() -> None:
    for p in (SITE_BRAND, SITE_HERITAGE, SITE_OG, KIT_OUT):
        p.mkdir(parents=True, exist_ok=True)

    font_black = inst(PLAYFAIR, 900)
    font_italic = inst(PLAYFAIR_ITALIC, 700)

    # --- SVG wordmarks ---
    svg, _ = primary_wordmark(font_black, font_italic, dark=False, tagline=False)
    p = SITE_BRAND / "logo-primary.svg"
    write(p, svg); copy_svg(p)
    # alias
    shutil.copy2(p, SITE_BRAND / "logo.svg")
    shutil.copy2(p, KIT_OUT / "logo.svg")

    svg, _ = primary_wordmark(font_black, font_italic, dark=False, tagline=True)
    p = SITE_BRAND / "logo-tagline.svg"
    write(p, svg); copy_svg(p)

    svg, _ = primary_wordmark(font_black, font_italic, dark=True, tagline=True)
    p = SITE_BRAND / "logo-dark.svg"
    write(p, svg); copy_svg(p)

    svg, _ = primary_wordmark(font_black, font_italic, dark=True, tagline=False)
    p = SITE_BRAND / "logo-dark-mark.svg"
    write(p, svg); copy_svg(p)

    for variant in ("blue", "cream"):
        svg = app_icon_svg(font_black, variant)
        p = SITE_BRAND / f"app-icon-{variant}.svg"
        write(p, svg); copy_svg(p)

    if "--svg-only" in sys.argv:
        print("svg only: kit crops left as they are")
        return

    # --- Kit rasters ---
    kit_im = Image.open(KIT).convert("RGB")
    crops = process_kit_crops(kit_im)
    save_heritage(crops["mascot"], "mascot")
    save_heritage(crops["temple"], "temple")
    save_heritage(crops["dancer-globe"], "dancer-globe")
    save_heritage(crops["scroll-banner"], "scroll-banner")
    # archive kit source lockups / icons (not the rejected pa-in-G mark)
    for key in ("lockup-dark-kit", "lockup-light-kit", "icon-blue-kit", "icon-cream-kit", "heritage-card-source"):
        crops[key].save(KIT_OUT / f"{key}.png", "PNG", optimize=True)

    print("kit rasters done")


if __name__ == "__main__":
    main()
