from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "integracion_preparada_webp"
OUT.mkdir(exist_ok=True)

ITEMS = [
    ("INV-1302", ROOT / "originales" / "INV-1302-fsp55.jpg", "compatible; selector oficial FSP 5.5"),
    ("INV-1303", ROOT / "originales" / "INV-1303-fsp60.jpg", "compatible; selector oficial FSP 6.0"),
    ("INV-1304", ROOT / "originales" / "INV-1304-fsp70.jpg", "compatible; selector oficial FSP 7.0"),
    ("INV-1977", ROOT / "originales" / "INV-1977-champagne-kiss.jpg", "compatible; selector oficial Champagne Kiss"),
    ("INV-1317", ROOT / "alternativos" / "INV-1317-golden-girl-alt.jpg", "compatible; selector oficial Golden Girl"),
    ("INV-1316", ROOT / "alternativos" / "INV-1316-hot-shot-alt.jpg", "compatible con reserva; composicion de dos tubos"),
    ("INV-1333", ROOT / "originales" / "INV-1333-hot-mama.jpg", "excepcion; fondo escenificado"),
    ("INV-1331", ROOT / "originales" / "INV-1331-mega-bronzer.jpg", "excepcion; fondo escenificado"),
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
