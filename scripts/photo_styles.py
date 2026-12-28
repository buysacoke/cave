"""Two looks for a label photo, made from a cutout mask of the bottle (rembg, runs locally, free).

plain: the bottle on a flat background in the app's paper colour.
faded: the scene in dim, slightly warm black and white with darker corners ("moody, a little warm"),
       with the bottle in full colour. This is the one the app shows.
"""
import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageChops
from rembg import new_session, remove

PAPER = (246, 241, 234)  # the app's background colour
_session = None


def mask_for(img: Image.Image) -> Image.Image:
    global _session
    if _session is None:
        _session = new_session("isnet-general-use")
    m = remove(img, session=_session, only_mask=True, post_process_mask=True)
    m = m.convert("L")
    # Close small holes, then pull the edge in slightly so no sliver of background (a light fringe) stays
    # on the bottle, then soften the edge a touch.
    m = m.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    shrink = 3 if img.height < 1000 else 5
    m = m.filter(ImageFilter.MinFilter(shrink))
    return m.filter(ImageFilter.GaussianBlur(max(1, img.height // 1000)))


def plain(img: Image.Image, m: Image.Image) -> Image.Image:
    bg = Image.new("RGB", img.size, PAPER)
    # A faint shadow under the bottle so it doesn't look pasted on.
    shadow = m.filter(ImageFilter.GaussianBlur(img.width // 40)).point(lambda v: v * 0.18)
    shadow = ImageChops.offset(shadow, img.width // 80, img.width // 60)
    bg = Image.composite(Image.new("RGB", img.size, (120, 100, 90)), bg, shadow)
    return Image.composite(img, bg, m)


def faded(img: Image.Image, m: Image.Image) -> Image.Image:
    w, h = img.size
    g = ImageOps.grayscale(img).filter(ImageFilter.GaussianBlur(w // 250 + 1))
    g = np.asarray(ImageOps.autocontrast(g, cutoff=2), dtype=np.float32) / 255
    # Warm grey: a touch of brown in the shadows.
    tone = np.stack([g * 235 + 7.5, g * 212.5 + 9, g * 190 + 10], -1)
    # Dim it toward a dark warm brown...
    tone = tone * 0.65 + np.array([44, 35, 28], dtype=np.float32) * 0.35
    # ...and darken the corners.
    y, x = np.ogrid[:h, :w]
    d = np.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2) / 1.4
    tone *= (1 - 0.5 * np.clip(d, 0, 1) ** 2)[..., None]
    bg = Image.fromarray(tone.clip(0, 255).astype(np.uint8))
    return Image.composite(img, bg, m)


def styles(img: Image.Image):
    img = ImageOps.exif_transpose(img).convert("RGB")
    m = mask_for(img)
    return plain(img, m), faded(img, m), m
