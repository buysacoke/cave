"""Two looks for a label photo, made from a cutout mask of the bottle (rembg, runs locally, free).

plain: the bottle on a flat background in the app's paper colour.
faded: the scene in dim, slightly warm black and white with darker corners ("moody, a little warm"),
       with the bottle in full colour. This is the one the app shows.
"""
import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageChops
from scipy import ndimage
from rembg import new_session, remove

PAPER = (246, 241, 234)  # the app's background colour
_session = None


def mask_for(img: Image.Image) -> Image.Image:
    global _session
    if _session is None:
        _session = new_session("isnet-general-use")
    m = remove(img, session=_session, only_mask=True, post_process_mask=True)
    m = main_bottle(m.convert("L"))
    # Close small holes, then pull the edge in slightly so no sliver of background (a light fringe) stays
    # on the bottle, then soften the edge a touch.
    m = m.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    shrink = 3 if img.height < 1000 else 5
    m = m.filter(ImageFilter.MinFilter(shrink))
    return m.filter(ImageFilter.GaussianBlur(max(1, img.height // 1000)))


def main_bottle(m: Image.Image) -> Image.Image:
    """Keep only the main bottle. rembg sometimes also picks up a bag or a second bottle in the back."""
    a = np.asarray(m)
    labels, n = ndimage.label(a > 128)
    if n <= 1:
        return m
    sizes = ndimage.sum(np.ones_like(labels), labels, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    ys, xs = np.nonzero(labels == main)
    x0, x1 = xs.min(), xs.max()
    keep = np.zeros(n + 1, bool)
    keep[main] = True
    # Small pieces of the same bottle (say a capsule cut off by a reflection) sit inside its width.
    for i, (cy, cx) in enumerate(ndimage.center_of_mass(a > 128, labels, range(1, n + 1)), 1):
        if i != main and x0 <= cx <= x1 and sizes[i - 1] < sizes[main - 1] * 0.25:
            keep[i] = True
    near = ndimage.binary_dilation(keep[labels], iterations=3)
    return Image.fromarray(np.where(near, a, 0).astype(np.uint8))


def unblue(img: Image.Image) -> Image.Image:
    """Dark bottle glass reflects window light as navy blue, which the eye doesn't see.
    Turn dark blue pixels back toward a dark warm neutral. Bright blues (a blue label) are left alone."""
    a = np.asarray(img, dtype=np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    v = mx / 255
    k = np.clip((0.66 - v) / 0.16, 0, 1) * ((b >= mx) & (b > r) & (mx - mn > 12))
    y = 0.3 * r + 0.59 * g + 0.11 * b
    keep = 1 - 0.85 * k
    out = np.stack([y + (r - y) * keep + 6 * k, y + (g - y) * keep + 2 * k, y + (b - y) * keep - 4 * k], -1)
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))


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
    img = Image.composite(unblue(img), img, m)  # only on the bottle
    return plain(img, m), faded(img, m), m
