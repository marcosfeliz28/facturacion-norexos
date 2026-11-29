from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "integracion_preparada_webp"
OUT.mkdir(exist_ok=True)

ITEMS = [
    ("INV-1567", ROOT / "originales" / "INV-1567-ballerina-girl.jpg", "exacta"),
    ("INV-1569", ROOT / "originales" / "INV-1569-barbie-pink.jpg", "exacta"),
    ("INV-1563", ROOT / "originales" / "INV-1563-barry-in-love.jpg", "exacta visual; selector Barry"),
    ("INV-1564", ROOT / "originales" / "INV-1564-blue-my-mind.jpg", "exacta"),
    ("INV-1565", ROOT / "originales" / "INV-1565-fresh-aqua.jpg", "exacta"),
    ("INV-1568", ROOT / "originales" / "INV-1568-purple-cream.jpg", "exacta"),
    ("INV-1562", ROOT / "originales" / "INV-1562-rockstar.jpg", "compatible; oficial Rockstar"),
    ("INV-1298", ROOT / "alternativas_oficiales" / "1298-bfp01-5377685.png", "compatible; selector Translucent Dream"),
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
        if sku.startswith("INV-15"):
            # Las bases oficiales vienen centradas en lienzos blancos muy amplios.
            # El umbral conserva el envase completo y solo elimina margen exterior.
            background = Image.new("RGB", rgb.size, "white")
            difference = ImageChops.difference(rgb, background).convert("L")
            mask = difference.point(lambda value: 255 if value > 10 else 0)
            bbox = mask.getbbox()
            if bbox:
                left, top, right, bottom = bbox
                pad_x = max(20, (right - left) // 18)
                pad_y = max(20, (bottom - top) // 24)
                rgb = rgb.crop(
                    (
                        max(0, left - pad_x),
                        max(0, top - pad_y),
                        min(rgb.width, right + pad_x),
                        min(rgb.height, bottom + pad_y),
                    )
                )
        rgb.thumbnail((760, 760), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (800, 800), "white")
        canvas.paste(rgb, ((800 - rgb.width) // 2, (800 - rgb.height) // 2))
        target = OUT / f"{sku}.webp"
        canvas.save(target, "WEBP", quality=92, method=6)
        rows.append(
            {
                "sku": sku,
                "archivo": target.name,
                "dimensiones_salida": "800x800",
                "dimensiones_fuente": source_size,
                "sha256_webp": sha256(target),
                "estado": status,
            }
        )
        cards.append((sku, status, canvas.copy()))

manifest = OUT / "MANIFIESTO_WEBP.csv"
with manifest.open("w", newline="", encoding="utf-8-sig") as fh:
    writer = csv.DictWriter(fh, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)

sheet = Image.new("RGB", (4 * 420, 2 * 470), "#EDEDED")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default()
for index, (sku, status, image) in enumerate(cards):
    image.thumbnail((390, 390), Image.Resampling.LANCZOS)
    x = (index % 4) * 420 + 15
    y = (index // 4) * 470 + 15
    sheet.paste(image, (x, y))
    draw.text((x, y + 398), sku, fill="black", font=font)
    draw.text((x, y + 416), status, fill="#333333", font=font)
sheet.save(OUT / "CONTACTO_WEBP.jpg", quality=92)

print(f"webp={len(rows)}")
print(f"manifest_sha256={sha256(manifest)}")
print(f"contact_sha256={sha256(OUT / 'CONTACTO_WEBP.jpg')}")
