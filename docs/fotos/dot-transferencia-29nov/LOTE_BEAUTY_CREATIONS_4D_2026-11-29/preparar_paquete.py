from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "candidatos"
OUT.mkdir(exist_ok=True)

rows = list(csv.DictReader((ROOT / "EVIDENCIA_BEAUTY_CREATIONS_4D.csv").open(encoding="utf-8-sig")))

def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()

manifest = []
thumbs = []
for row in rows:
    src = ROOT / row["archivo_original_seleccionado"]
    with Image.open(src) as opened:
        opened.load()
        im = opened.convert("RGBA")
    bg = Image.new("RGBA", im.size, "white")
    bg.alpha_composite(im)
    rgb = bg.convert("RGB")
    fitted = ImageOps.contain(rgb, (740, 740), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (800, 800), "white")
    canvas.paste(fitted, ((800 - fitted.width) // 2, (800 - fitted.height) // 2))
    dst = OUT / f'{row["sku"]}.webp'
    canvas.save(dst, "WEBP", quality=92, method=6)
    manifest.append({"tipo":"original_seleccionado","sku":row["sku"],"ruta":row["archivo_original_seleccionado"],"ancho":row["ancho_px"],"alto":row["alto_px"],"sha256":digest(src)})
    manifest.append({"tipo":"candidato_webp","sku":row["sku"],"ruta":str(dst.relative_to(ROOT)).replace("\\","/"),"ancho":800,"alto":800,"sha256":digest(dst)})
    thumbs.append((row, canvas))

with (ROOT / "MANIFIESTO_SHA256.csv").open("w", newline="", encoding="utf-8-sig") as f:
    writer = csv.DictWriter(f, fieldnames=["tipo","sku","ruta","ancho","alto","sha256"])
    writer.writeheader()
    writer.writerows(manifest)

sheet = Image.new("RGB", (1600, 1000), "#ececec")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default(size=26)
small = ImageFont.load_default(size=20)
for i, (row, im) in enumerate(thumbs):
    x = i * 400
    preview = ImageOps.contain(im, (380, 780), Image.Resampling.LANCZOS)
    sheet.paste(preview, (x + 10, 10))
    draw.rectangle((x + 10, 805, x + 390, 985), fill="white")
    color = "#b43b20" if row["sku"] == "INV-1380" else "#08783e"
    status = "EXACTA / COMPOSICION" if row["sku"] == "INV-1380" else "EXACTA / LIMPIA"
    draw.text((x + 20, 820), row["sku"], fill=color, font=font)
    draw.text((x + 20, 865), status, fill=color, font=small)
    draw.text((x + 20, 910), row["nombre_catalogo"][:30], fill="black", font=small)
sheet.save(ROOT / "CONTACTO_BEAUTY_CREATIONS_4D.jpg", "JPEG", quality=92)

print(f"Preparados {len(rows)} candidatos y {len(manifest)} entradas de manifiesto")
