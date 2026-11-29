from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "integracion_preparada_webp"
OUT.mkdir(exist_ok=True)

ITEMS = [
    ("INV-1334", ROOT / "originales" / "INV-1334-mojave-desert.jpg", "excepcion; fondo escenificado"),
    ("INV-1332", ROOT / "originales" / "INV-1332-sunny-hunny.jpg", "excepcion; fondo escenificado"),
    ("INV-1353", ROOT / "originales" / "INV-1353-all-yours.jpg", "compatible; selector oficial All Yours"),
    ("INV-1354", ROOT / "originales" / "INV-1354-dirty-thoughts.jpg", "compatible; selector oficial Dirty Thoughts"),
    ("INV-1352", ROOT / "originales" / "INV-1352-so-its-mine.jpg", "compatible; selector oficial So Its Mine"),
    ("1659", ROOT / "originales" / "1659-strings-attached.png", "excepcion; sello IPSY externo"),
    ("INV-1351", ROOT / "originales" / "INV-1351-tell-me-more.jpg", "compatible; selector oficial Tell Me More"),
    ("INV-1318", ROOT / "alternativos" / "INV-1318-pink-poise-alt2.png", "compatible; producto aislado oficial"),
    ("INV-1378", ROOT / "originales" / "INV-1378-butta-u-up.png", "compatible; selector oficial Butta U Up"),
    ("INV-1376", ROOT / "originales" / "INV-1376-sorry-im-latte.png", "excepcion; composicion de varias unidades"),
]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().upper()


rows = []
cards = []
for sku, source, status in ITEMS:
    with Image.open(source) as opened:
        rgb = opened.convert("RGB")
        source_size = f"{opened.width}x{opened.height}"
        rgb.thumbnail((760, 760), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (800, 800), "white")
        canvas.paste(rgb, ((800 - rgb.width) // 2, (800 - rgb.height) // 2))
        target = OUT / f"{sku}.webp"
        canvas.save(target, "WEBP", quality=92, method=6)
        rows.append({
            "sku": sku,
            "archivo": target.name,
            "dimensiones_salida": "800x800",
            "dimensiones_fuente": source_size,
            "sha256_webp": sha256(target),
            "estado": status,
        })
        cards.append((sku, status, canvas.copy()))

manifest = OUT / "MANIFIESTO_WEBP.csv"
with manifest.open("w", newline="", encoding="utf-8-sig") as fh:
    writer = csv.DictWriter(fh, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)

sheet = Image.new("RGB", (5 * 336, 2 * 390), "#EDEDED")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default()
for index, (sku, status, image) in enumerate(cards):
    image.thumbnail((310, 310), Image.Resampling.LANCZOS)
    x = (index % 5) * 336 + 13
    y = (index // 5) * 390 + 13
    sheet.paste(image, (x, y))
    draw.text((x, y + 318), sku, fill="black", font=font)
    draw.text((x, y + 336), status, fill="#333333", font=font)
sheet.save(OUT / "CONTACTO_WEBP.jpg", quality=92)

print(f"webp={len(rows)}")
print(f"manifest_sha256={sha256(manifest)}")
print(f"contact_sha256={sha256(OUT / 'CONTACTO_WEBP.jpg')}")
