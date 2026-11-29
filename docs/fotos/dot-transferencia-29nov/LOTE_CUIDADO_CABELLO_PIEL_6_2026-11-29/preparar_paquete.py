from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "candidatos"
OUT.mkdir(exist_ok=True)
rows = list(csv.DictReader((ROOT / "EVIDENCIA_CUIDADO_6.csv").open(encoding="utf-8-sig")))


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


manifest = []
thumbs = []
for row in rows:
    src = ROOT / row["archivo_original_seleccionado"]
    with Image.open(src) as opened:
        opened.load()
        width, height = opened.size
        if (width, height) != (int(row["ancho_px"]), int(row["alto_px"])):
            raise ValueError(f"Dimensiones inesperadas para {src}: {(width, height)}")
        if digest(src) != row["sha256_original"]:
            raise ValueError(f"SHA-256 inesperado para {src}")
        rgba = opened.convert("RGBA")

    white = Image.new("RGBA", rgba.size, "white")
    white.alpha_composite(rgba)
    fitted = ImageOps.contain(white.convert("RGB"), (740, 740), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (800, 800), "white")
    canvas.paste(fitted, ((800 - fitted.width) // 2, (800 - fitted.height) // 2))
    dst = OUT / f'{row["sku"]}.webp'
    canvas.save(dst, "WEBP", quality=92, method=6)

    manifest.append({"tipo":"original","sku":row["sku"],"ruta":row["archivo_original_seleccionado"],"ancho":width,"alto":height,"sha256":digest(src)})
    manifest.append({"tipo":"candidato_webp","sku":row["sku"],"ruta":str(dst.relative_to(ROOT)).replace("\\","/"),"ancho":800,"alto":800,"sha256":digest(dst)})
    thumbs.append((row, canvas))

with (ROOT / "MANIFIESTO_SHA256.csv").open("w", newline="", encoding="utf-8-sig") as f:
    writer = csv.DictWriter(f, fieldnames=["tipo","sku","ruta","ancho","alto","sha256"])
    writer.writeheader()
    writer.writerows(manifest)

sheet = Image.new("RGB", (1800, 2000), "#e9e9e9")
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default(size=27)
small = ImageFont.load_default(size=19)
for i, (row, im) in enumerate(thumbs):
    col, line = i % 3, i // 3
    x, y = col * 600, line * 1000
    preview = ImageOps.contain(im, (560, 760), Image.Resampling.LANCZOS)
    sheet.paste(preview, (x + 20, y + 15))
    draw.rectangle((x + 20, y + 795, x + 580, y + 980), fill="white")
    pending = "no observable" in row["estado_presentacion"] or "no visibles" in row["estado_presentacion"]
    color = "#a45112" if pending else "#08783e"
    status = "IDENTIDAD OK / TAMANO PENDIENTE" if pending else "IDENTIDAD + TAMANO OK"
    display_name = row["nombre_catalogo"].replace("Nº", "No.").replace("é", "e")
    draw.text((x + 35, y + 810), row["sku"], fill=color, font=font)
    draw.text((x + 35, y + 855), status, fill=color, font=small)
    draw.text((x + 35, y + 905), display_name[:47], fill="black", font=small)
sheet.save(ROOT / "CONTACTO_CUIDADO_6.jpg", "JPEG", quality=92)
print(f"Preparados {len(rows)} candidatos y {len(manifest)} entradas")
