"""Style a few real label photos at full size without saving anything to Supabase (read-only, public data).
Run by .github/workflows/photo-preview.yml; the results are uploaded as a workflow artifact."""
import io, json, os, urllib.request
from PIL import Image
from photo_styles import styles

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_ANON_KEY"]
N = int(os.environ.get("PREVIEW_COUNT", "6"))
os.makedirs("preview", exist_ok=True)


def get(path):
    req = urllib.request.Request(URL + path, headers={"apikey": KEY, "Authorization": f"Bearer {KEY}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


wines = json.loads(get("/rest/v1/wines?select=producer,name,label_photo_path&label_photo_path=not.is.null&order=created_at.desc"))
for i, w in enumerate(wines[:N]):
    img = Image.open(io.BytesIO(get(f"/storage/v1/object/public/labels/{w['label_photo_path']}")))
    _, faded, _ = styles(img)
    name = f"{i + 1:02d}-{(w['producer'] or 'wine')[:20]}".replace(" ", "-").replace("/", "-")
    img.convert("RGB").save(f"preview/{name}-original.jpg", quality=92)
    faded.save(f"preview/{name}-moody.jpg", quality=92)
    print(name, img.size)
