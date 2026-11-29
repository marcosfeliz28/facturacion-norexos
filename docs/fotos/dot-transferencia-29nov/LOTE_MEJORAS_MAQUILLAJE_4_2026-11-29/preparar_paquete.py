from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
import csv
import hashlib
import textwrap

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "candidatos"
OUT.mkdir(exist_ok=True)
rows = list(csv.DictReader((ROOT / "EVIDENCIA_MEJORAS_MAQUILLAJE_4.csv").open(encoding="utf-8-sig")))


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


manifest = []
cards = []
for row in rows:
    src = ROOT / row["archivo_seleccionado"]
    with Image.open(src) as opened:
        opened.load()
        width, height = opened.size
        if (width, height) != (int(row["ancho_px"]), int(row["alto_px"])):
            raise ValueError(f"Dimensiones inesperadas: {src}")
        if digest(src) != row["sha256"]:
            raise ValueError(f"SHA-256 inesperado: {src}")
        rgba = opened.convert("RGBA")
    white = Image.new("RGBA", rgba.size, "white")
    white.alpha_composite(rgba)
    fitted = ImageOps.contain(white.convert("RGB"), (740, 740), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (800, 800), "white")
    canvas.paste(fitted, ((800 - fitted.width) // 2, (800 - fitted.height) // 2))

    manifest.append({"tipo": "seleccionado", "sku": row["sku"], "ruta": row["archivo_seleccionado"], "ancho": width, "alto": height, "sha256": digest(src)})
    if row["estado_decision"].startswith("apta"):
        dst = OUT / f'{row["sku"]}.webp'
        canvas.save(dst, "WEBP", quality=92, method=6)
        manifest.append({"tipo": "candidato_webp", "sku": row["sku"], "ruta": str(dst.relative_to(ROOT)).replace("\\", "/"), "ancho": 800, "alto": 800, "sha256": digest(dst)})
    cards.append((row, canvas))

with (ROOT / "MANIFIESTO_SHA256.csv").open("w", newline="", encoding="utf-8-sig") as handle:
    writer = csv.DictWriter(handle, fieldnames=["tipo", "sku", "ruta", "ancho", "alto", "sha256"])
    writer.writeheader()
    writer.writerows(manifest)

sheet = Image.new("RGB", (1600, 1800), "#e9e9e9")
draw = ImageDraw.Draw(sheet)
font_path = Path("C:/Windows/Fonts/arial.ttf")
font = ImageFont.truetype(font_path, 30) if font_path.exists() else ImageFont.load_default(size=30)
small = ImageFont.truetype(font_path, 20) if font_path.exists() else ImageFont.load_default(size=20)
for i, (row, image) in enumerate(cards):
    col, line = i % 2, i // 2
    x, y = col * 800, line * 900
    preview = ImageOps.contain(image, (740, 680), Image.Resampling.LANCZOS)
    sheet.paste(preview, (x + 30, y + 20))
    draw.rectangle((x + 30, y + 720, x + 770, y + 875), fill="white")
    pending = row["estado_decision"].startswith("decisión")
    color = "#a45112" if pending else "#08783e"
    status = "DECISIÓN: ENVASE 30H VS CATÁLOGO 24H" if pending else "EXACTA / ALTA RESOLUCIÓN"
    draw.text((x + 50, y + 738), row["sku"], fill=color, font=font)
    draw.text((x + 50, y + 790), status, fill=color, font=small)
    title = "\n".join(textwrap.wrap(row["nombre_catalogo"], width=56)[:2])
    draw.multiline_text((x + 50, y + 828), title, fill="black", font=small, spacing=3)
sheet.save(ROOT / "CONTACTO_MEJORAS_MAQUILLAJE_4.jpg", "JPEG", quality=92)
print(f"Validados {len(rows)} seleccionados; {len(manifest)} entradas de manifiesto")
