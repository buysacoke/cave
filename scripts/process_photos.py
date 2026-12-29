"""Make the plain and faded versions of label photos that don't have them yet.

Run by .github/workflows/photo-styles.yml. Needs SUPABASE_URL and SUPABASE_SERVICE_KEY.
A wine is (re)processed when its label_photo_path differs from styled_from, so a replaced photo gets new styles,
or when its styled files are from an older VERSION of the styles (new file names, so no cached old copy shows).
"""
import io, json, os, sys, urllib.request

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_KEY"]
MAX = int(os.environ.get("MAX_PHOTOS", "60"))
VERSION = 2  # bump to restyle every photo
HEAD = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}


def call(method, path, body=None, headers=None, raw=False):
    req = urllib.request.Request(URL + path, data=body, method=method, headers={**HEAD, **(headers or {})})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
        return data if raw else (json.loads(data) if data else None)


def todo():
    rows = call("GET", "/rest/v1/wines?select=id,label_photo_path,styled_from,photo_faded_path&label_photo_path=not.is.null")
    current = lambda w: (w.get("photo_faded_path") or "").endswith(f"-v{VERSION}.jpg")
    return [w for w in rows if w["label_photo_path"] != w.get("styled_from") or not current(w)]


def jpeg(img):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=86)
    return buf.getvalue()


def main():
    try:
        wines = todo()
    except Exception as e:  # for example photo-styles.sql not run yet
        print(f"Could not list photos ({e})", file=sys.stderr)
        wines = []
    if "--count" in sys.argv:
        print(len(wines))
        return
    from PIL import Image  # only needed when there is work to do
    from photo_styles import styles

    print(f"{len(wines)} photos to style, doing up to {MAX}")
    for w in wines[:MAX]:
        src = w["label_photo_path"]
        try:
            img = Image.open(io.BytesIO(call("GET", f"/storage/v1/object/public/labels/{src}", raw=True)))
            plain, faded, _ = styles(img)
            stem = "styled/" + src.rsplit(".", 1)[0]
            paths = {}
            for name, out in (("plain", plain), ("faded", faded)):
                path = f"{stem}-{name}-v{VERSION}.jpg"
                call("POST", f"/storage/v1/object/labels/{path}", jpeg(out), {"Content-Type": "image/jpeg", "x-upsert": "true"})
                paths[name] = path
            call(
                "PATCH",
                f"/rest/v1/wines?id=eq.{w['id']}",
                json.dumps({"photo_plain_path": paths["plain"], "photo_faded_path": paths["faded"], "styled_from": src}).encode(),
                {"Content-Type": "application/json", "Prefer": "return=minimal"},
            )
            print("styled", src)
        except Exception as e:  # one bad photo shouldn't stop the rest
            print("failed", src, e)


if __name__ == "__main__":
    main()
