#!/usr/bin/env python3
"""Llena los datos de venta de apps/landing (contacto e instalador).

Uso:
  python3 scripts/landing-completar.py --comprobar
  python3 scripts/landing-completar.py --whatsapp 18095551234 --correo ventas@norexos.net \
      --instalador-url https://... --version 0.1.1 --sha256 <64 hex>

  python3 scripts/landing-completar.py --descarga-pronto
      (cambia la sección de descarga por "pronto, pídelo por WhatsApp" mientras no haya instalador público)

--comprobar falla si queda algún dato sin llenar; correr antes de publicar.
"""
import argparse, pathlib, re, sys

PRONTO = {
    "index.html": """<section id="descarga" class="wrap">
        <h2 class="section-title">Plan Instalado para Windows</h2>
        <p class="section-sub">La descarga directa estará disponible pronto. Mientras tanto, escríbenos y te lo instalamos y activamos.</p>
        <p class="cta-row">
          <a class="btn btn-primary" href="#contacto">Pedir el plan Instalado</a>
        </p>
      </section>""",
    "en/index.html": """<section id="download" class="wrap">
        <h2 class="section-title">Installed plan for Windows</h2>
        <p class="section-sub">Direct download is coming soon. Until then, write to us and we will install and activate it for you.</p>
        <p class="cta-row">
          <a class="btn btn-primary" href="#contact">Ask for the Installed plan</a>
        </p>
      </section>""",
}

RAIZ = pathlib.Path(__file__).resolve().parent.parent / "apps" / "landing"
CLAVES = ["WHATSAPP_VENTAS", "CORREO_VENTAS", "DESCARGA_INSTALADOR_URL", "VERSION_INSTALADOR", "SHA256_INSTALADOR"]
ARCHIVOS = [RAIZ / "index.html", RAIZ / "en" / "index.html"]

def pendientes():
    return {f.relative_to(RAIZ).as_posix(): [k for k in CLAVES if k in f.read_text(encoding="utf-8")] for f in ARCHIVOS}

def main():
    a = argparse.ArgumentParser()
    a.add_argument("--comprobar", action="store_true")
    a.add_argument("--descarga-pronto", action="store_true")
    a.add_argument("--whatsapp"); a.add_argument("--correo")
    a.add_argument("--instalador-url"); a.add_argument("--version"); a.add_argument("--sha256")
    o = a.parse_args()
    if o.whatsapp and not re.fullmatch(r"\d{10,15}", o.whatsapp): sys.exit("whatsapp: solo dígitos, con código de país (ej. 18095551234)")
    if o.correo and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", o.correo): sys.exit("correo no válido")
    if o.instalador_url and not o.instalador_url.startswith("https://"): sys.exit("instalador-url debe empezar con https://")
    if o.sha256 and not re.fullmatch(r"[0-9a-f]{64}", o.sha256): sys.exit("sha256: 64 caracteres hex en minúscula")
    valores = {"WHATSAPP_VENTAS": o.whatsapp, "CORREO_VENTAS": o.correo, "DESCARGA_INSTALADOR_URL": o.instalador_url,
               "VERSION_INSTALADOR": o.version, "SHA256_INSTALADOR": o.sha256}
    for f in ARCHIVOS:
        t = f.read_text(encoding="utf-8")
        for k, v in valores.items():
            if v: t = t.replace(k, v)
        if o.descarga_pronto:
            t = re.sub(r"(<!-- DESCARGA:INICIO -->\s*).*?(\s*<!-- DESCARGA:FIN -->)",
                       lambda m: m.group(1) + PRONTO[f.relative_to(RAIZ).as_posix()] + m.group(2), t, flags=re.S)
        f.write_text(t, encoding="utf-8")
    falta = {k: v for k, v in pendientes().items() if v}
    if falta:
        print("Falta llenar:", falta)
        if o.comprobar: sys.exit(1)
    else:
        print("Todo lleno.")

if __name__ == "__main__":
    main()
