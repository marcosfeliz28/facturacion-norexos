from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
ORIG = ROOT / "originales"
OUT = ROOT / "candidatos"
OUT.mkdir(exist_ok=True)

rows = list(csv.DictReader((ROOT / "EVIDENCIA_SUPLEMENTOS_2001_2010.csv").open(encoding="utf-8-sig")))

def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().upper()

def flatten(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    bg = Image.new("RGBA", im.size, "white")
    bg.alpha_composite(im)
    return bg.convert("RGB")

manifest = []
thumbs = []
for row in rows:
    src = ROOT / row["archivo_original"]
    with Image.open(src) as opened:
        opened.load()
        im = flatten(opened)
    fitted = ImageOps.contain(im, (740, 740), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (800, 800), "white")
    canvas.paste(fitted, ((800 - fitted.width) // 2, (800 - fitted.height) // 2))
    dst = OUT / f'{row["sku"]}.webp'
    canvas.save(dst, "WEBP", quality=92, method=6)
    manifest.append({"tipo": "original", "sku": row["sku"], "ruta": row["archivo_original"], "ancho": row["ancho_px"], "alto": row["alto_px"], "sha256": sha256(src)})
    manifest.append({"tipo": "candidato_webp", "sku": row["sku"], "ruta": str(dst.relative_to(ROOT)).replace("\\", "/"), "ancho": 800, "alto": 800, "sha256": sha256(dst)})
    thumbs.append((row, canvas.copy()))

with (ROOT / "MANIFIESTO_SHA256.csv").open("w", newline="", encoding="utf-8-sig") as f:
    writer = csv.DictWriter(f, fieldnames=["tipo", "sku", "ruta", "ancho", "alto", "sha256"])
    writer.writeheader()
    writer.writerows(manifest)

sheet = Image.new("RGB", (2400, 2000), "#ececec")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default(size=28)
small = ImageFont.load_default(size=22)
for index, (row, im) in enumerate(thumbs):
    col = index % 5
    rr = index // 5
    x, y = col * 480, rr * 1000
    preview = ImageOps.contain(im, (450, 820), Image.Resampling.LANCZOS)
    sheet.paste(preview, (x + 15, y + 10))
    status = "EXACTA" if row["estado_identidad"] == "exacta" else "EXCEPCION"
    color = "#08783e" if status == "EXACTA" else "#b43b20"
    draw.rectangle((x + 15, y + 845, x + 465, y + 990), fill="white")
    draw.text((x + 25, y + 855), f'{row["sku"]}  {status}', fill=color, font=font)
    note = row["nombre_catalogo"][:40]
    draw.text((x + 25, y + 900), note, fill="black", font=small)
sheet.save(ROOT / "CONTACTO_SUPLEMENTOS_2001_2010.jpg", "JPEG", quality=92)

print(f"Preparados {len(rows)} candidatos y {len(manifest)} entradas de manifiesto.")
