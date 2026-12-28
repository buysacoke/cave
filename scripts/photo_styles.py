"""Two looks for a label photo, made from a cutout mask of the bottle (rembg, runs locally, free).

plain: the bottle on a flat background in the app's paper colour.
faded: the original scene in soft, washed-out black and white, with the bottle in full colour.
"""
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
    # Keep the largest solid shape only lightly cleaned: close small holes, then soften the edge a touch.
    m = m.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    return m.filter(ImageFilter.GaussianBlur(max(1, img.width // 400)))


def plain(img: Image.Image, m: Image.Image) -> Image.Image:
    bg = Image.new("RGB", img.size, PAPER)
    # A faint shadow under the bottle so it doesn't look pasted on.
    shadow = m.filter(ImageFilter.GaussianBlur(img.width // 40)).point(lambda v: v * 0.18)
    shadow = ImageChops.offset(shadow, img.width // 80, img.width // 60)
    bg = Image.composite(Image.new("RGB", img.size, (120, 100, 90)), bg, shadow)
    return Image.composite(img, bg, m)


def faded(img: Image.Image, m: Image.Image) -> Image.Image:
    grey = ImageOps.grayscale(img).filter(ImageFilter.GaussianBlur(img.width // 250 + 1))
    grey = ImageOps.autocontrast(grey, cutoff=2).convert("RGB")
    washed = Image.blend(grey, Image.new("RGB", img.size, PAPER), 0.55)
    return Image.composite(img, washed, m)


def styles(img: Image.Image):
    img = ImageOps.exif_transpose(img).convert("RGB")
    m = mask_for(img)
    return plain(img, m), faded(img, m), m
