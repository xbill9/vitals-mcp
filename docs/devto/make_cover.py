"""Textless cover for the vitals-mcp DEV post: a laptop whose webcam reads a pulse
(orange) and a breathing wave (blue) off the person in front of it.
Writes devto-cover.<hash>.jpg (1376x578) and builder-cover.<hash>.jpg (1200x675)."""
import hashlib, math, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

SURFACE = (26, 26, 25); PAPER = (195, 194, 183); RULE = (58, 58, 55)
BLUE = (57, 135, 229); ORANGE = (217, 89, 38)
S = 2  # draw at 2x, then downsample


def draw(w, h):
    W, H = w * S, h * S
    img = Image.new("RGB", (W, H), SURFACE)
    cx, cy = W // 2, int(H * 0.47)

    # breathing wave: a slow blue sine across the whole width, behind the laptop
    glow = Image.new("RGB", (W, H), (0, 0, 0)); g = ImageDraw.Draw(glow)
    pts = [(x, cy + 0.20 * H * math.sin(2 * math.pi * x / (0.55 * W))) for x in range(0, W, 4)]
    g.line(pts, fill=BLUE, width=10 * S)
    img = Image.composite(Image.blend(img, glow.filter(ImageFilter.GaussianBlur(14 * S)), 0.55), img,
                          glow.convert("L").point(lambda v: 255 if v else 0).filter(ImageFilter.GaussianBlur(14 * S)))
    d = ImageDraw.Draw(img)
    d.line(pts, fill=BLUE, width=3 * S)

    # laptop: screen and base
    sw, sh = int(H * 0.86), int(H * 0.52)
    x0, y0 = cx - sw // 2, cy - int(sh * 0.62)
    d.rounded_rectangle([x0, y0, x0 + sw, y0 + sh], radius=14 * S, fill=(36, 36, 34), outline=PAPER, width=3 * S)
    d.rounded_rectangle([x0 + 14 * S, y0 + 22 * S, x0 + sw - 14 * S, y0 + sh - 14 * S], radius=6 * S, fill=SURFACE, outline=RULE, width=2 * S)
    bw = int(sw * 1.22); by = y0 + sh
    d.polygon([(cx - sw // 2, by), (cx + sw // 2, by), (cx + bw // 2, by + 20 * S), (cx - bw // 2, by + 20 * S)], fill=PAPER)

    # webcam dot with a soft blue halo
    cam = (cx, y0 + 11 * S)
    for r, a in ((22, 40), (14, 90), (8, 255)):
        halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(halo).ellipse([cam[0] - r * S, cam[1] - r * S, cam[0] + r * S, cam[1] + r * S], fill=BLUE + (a,))
        img.paste(halo, (0, 0), halo.filter(ImageFilter.GaussianBlur(3 * S)))
    d = ImageDraw.Draw(img)
    d.ellipse([cam[0] - 4 * S, cam[1] - 4 * S, cam[0] + 4 * S, cam[1] + 4 * S], fill=(230, 240, 255))

    # pulse trace on the screen: flat, one heartbeat spike, flat, another
    ix0, ix1 = x0 + 34 * S, x0 + sw - 34 * S
    base = y0 + int(sh * 0.58); u = (ix1 - ix0) / 20
    beat = [(0, 0), (5, 0), (6, -0.6), (7, 0), (7.6, 0.5), (8.4, -3.2), (9.2, 1.2), (9.8, 0), (11.5, -0.5), (13, 0),
            (14, 0), (14.6, 0.5), (15.4, -3.2), (16.2, 1.2), (16.8, 0), (18.3, -0.5), (20, 0)]
    trace = [(ix0 + t * u, base + v * u) for t, v in beat]
    d.line(trace, fill=ORANGE, width=5 * S, joint="curve")
    return img.resize((w, h), Image.LANCZOS)


def save(img, stem, out):
    tmp = out / f"{stem}.jpg"; img.save(tmp, quality=90)
    h = hashlib.sha256(tmp.read_bytes()).hexdigest()[:8]
    final = out / f"{stem}.{h}.jpg"; tmp.rename(final); print("wrote", final.name, img.size)


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent)
    save(draw(1376, 578), "devto-cover", out)
    save(draw(1200, 675), "builder-cover", out)
