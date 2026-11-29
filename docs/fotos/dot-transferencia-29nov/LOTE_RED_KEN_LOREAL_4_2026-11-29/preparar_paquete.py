from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
import csv
import hashlib
import textwrap

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "candidatos"
OUT.mkdir(exist_ok=True)
rows = list(csv.DictReader((ROOT / "EVIDENCIA_REDKEN_LOREAL_4.csv").open(encoding="utf-8-sig")))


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
    # El derivado sirve solamente para comparar; no cambia ni oculta la resolución nativa.
    fitted = ImageOps.contain(white.convert("RGB"), (740, 740), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (800, 800), "white")
    canvas.paste(fitted, ((800 - fitted.width) // 2, (800 - fitted.height) // 2))
    dst = OUT / f'{row["sku"]}.webp'
    canvas.save(dst, "WEBP", quality=92, method=6)

    manifest.append({"tipo": "original", "sku": row["sku"], "ruta": row["archivo_original_seleccionado"], "ancho": width, "alto": height, "sha256": digest(src)})
    manifest.append({"tipo": "derivado_revision", "sku": row["sku"], "ruta": str(dst.relative_to(ROOT)).replace("\\", "/"), "ancho": 800, "alto": 800, "sha256": digest(dst)})
    thumbs.append((row, canvas))

with (ROOT / "MANIFIESTO_SHA256.csv").open("w", newline="", encoding="utf-8-sig") as f:
    writer = csv.DictWriter(f, fieldnames=["tipo", "sku", "ruta", "ancho", "alto", "sha256"])
    writer.writeheader()
    writer.writerows(manifest)

sheet = Image.new("RGB", (1600, 1800), "#e9e9e9")
draw = ImageDraw.Draw(sheet)
font_path = Path("C:/Windows/Fonts/arial.ttf")
font = ImageFont.truetype(font_path, 30) if font_path.exists() else ImageFont.load_default(size=30)
small = ImageFont.truetype(font_path, 20) if font_path.exists() else ImageFont.load_default(size=20)
for i, (row, im) in enumerate(thumbs):
    col, line = i % 2, i // 2
    x, y = col * 800, line * 900
    preview = ImageOps.contain(im, (740, 680), Image.Resampling.LANCZOS)
    sheet.paste(preview, (x + 30, y + 20))
    draw.rectangle((x + 30, y + 720, x + 770, y + 875), fill="white")
    native_ok = int(row["ancho_px"]) >= 800 and int(row["alto_px"]) >= 800
    color = "#08783e" if native_ok else "#a45112"
    status = "IDENTIDAD + TAMANO OK / NATIVO >=800" if native_ok else "IDENTIDAD + TAMANO OK / NATIVO 600"
    draw.text((x + 50, y + 738), row["sku"], fill=color, font=font)
    draw.text((x + 50, y + 790), status, fill=color, font=small)
    title = "\n".join(textwrap.wrap(row["nombre_catalogo"], width=56)[:2])
    draw.multiline_text((x + 50, y + 828), title, fill="black", font=small, spacing=3)
sheet.save(ROOT / "CONTACTO_REDKEN_LOREAL_4.jpg", "JPEG", quality=92)
print(f"Preparados {len(rows)} candidatos y {len(manifest)} entradas")
