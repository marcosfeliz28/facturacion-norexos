# Venta de Norexos en norexos.net — estado y pasos (18-dic-2026)

Rama: `claude/venta-norexos-net-18dic` (desde `claude/landing-corregida`). **Nada publicado,
ningún DNS cambiado, ningún dominio comprado.**

## 1. Por qué norexos.net no abre

`norexos.net` **nunca se registró**. Comprobado el 18-dic (solo lectura):

- La cuenta de Cloudflare de la dueña tiene estos dominios: comefeliz.app, macgen.store,
  nexorapos.net (registrados en Cloudflare) y marcosfeliz.com (solo DNS). No está norexos.net.
- No hay correo de registro de norexos.net en Gmail.
- Consulta de disponibilidad de Cloudflare Registrar: **norexos.net libre, US$11.86 al año**
  (renueva al mismo precio). norexos.com está ocupado por otra persona. norexos.ai libre a US$80.
- En Render no existe un servicio para la landing.

`docs/venta/PUBLICAR_LANDING_NOREXOS_NET.md` (1-nov) ya lo tenía como pendiente P2.

## 2. Qué cambió en la landing (`apps/landing/`)

- Portada ES y EN: sección **Precios** con Online US$45 al mes, Instalado US$400 pago único
  (1 sucursal, hasta 3 cajas, 1 año de actualizaciones y soporte) e IA opcional aparte,
  precios que la dueña dio el 18-dic (reemplazan los de `DECISIONES_PRECIOS_16NOV.md`). Se quitó «Programa piloto: próximamente».
- Nueva sección **Descargar el instalador** (Windows) con versión y SHA-256.
- Nueva sección **Contacto** con botón de WhatsApp (mensaje ya escrito) y correo.
- Menú: Precios · Descargar · Contacto. «Autoservicio» no se muestra (no se ofrece aún).
- `precios.html` y `en/pricing.html` ahora llevan a la sección de precios de la portada.
- `scripts/landing-completar.py` llena los 5 datos pendientes y, con `--comprobar`,
  falla si queda alguno. **Correrlo con `--comprobar` antes de publicar.**

Datos pendientes en el HTML: `WHATSAPP_VENTAS`, `CORREO_VENTAS`, `DESCARGA_INSTALADOR_URL`,
`VERSION_INSTALADOR`, `SHA256_INSTALADOR`.

## 3. El instalador hoy

- El CI `windows-installer` de `nexora-cloud` lo genera: último `Nexora-POS-Setup-0.1.1-prueba.exe`
  (18-dic 06:12 UTC, ~165 MB). En el runner de la PC queda copia en `C:\nexora-instaladores`.
- Los artefactos de GitHub vencen a los 7 días y piden iniciar sesión: **no sirven como enlace público**.
- Pesa demasiado para un sitio estático (Cloudflare Pages: 25 MB por archivo).
- Si la dueña decide esperar: `python3 scripts/landing-completar.py --descarga-pronto` cambia la sección
  por «La descarga directa estará disponible pronto» con botón a Contacto, y `--comprobar` pasa.
- Lugares posibles (decide la dueña): **Cloudflare R2** (ya tiene la cuenta; 10 GB gratis, sin
  costo de bajada) o **GitHub Releases** del repo (el repo hoy es público).
- Lleva el nombre «Nexora POS», versión «prueba» y **no está firmado**: Windows mostrará el aviso
  de SmartScreen al abrirlo.

### 3.1 Decisión del 18-dic: GitHub Releases

La dueña eligió **GitHub Releases**. Esta sesión de Claude no tiene permiso para crear releases, así que
la publica la dueña desde su PC (o ChatGPT, si ella se lo pide), con estos nombres exactos porque la
página ya apunta a ellos:

1. En `C:\nexora-instaladores`, tomar `Nexora-POS-Setup-0.1.1-prueba.exe` del run de CI del 18-dic 06:12 UTC
   (commit `f84d317`, rama `nexora-cloud`, los 3 trabajos en verde) y su `.sha256.txt`.
   Comprobar: `Get-FileHash -Algorithm SHA256 .\Nexora-POS-Setup-0.1.1-prueba.exe`.
2. Crear la release como **borrador** (no se ve en público hasta publicarla):
   `gh release create norexos-instalador-v0.1.1-prueba .\Nexora-POS-Setup-0.1.1-prueba.exe --draft --prerelease --target f84d31708082cb1cffae0efb36d368afd9875841 --title "Norexos instalador 0.1.1 (prueba)" --notes "Instalador de Norexos para Windows 10 y 11. Versión de prueba sin firmar: Windows mostrará el aviso de SmartScreen."`
3. Llenar el hash en la página: `python3 scripts/landing-completar.py --sha256 <hash en minúscula>` y luego `--comprobar`.
4. Publicar la release (quitar «borrador») el mismo día que se publique la página.

Ojo: las descargas de GitHub Releases solo son públicas mientras el repo sea **público**. Si el repo
pasa a privado, el botón de descarga deja de funcionar para los clientes; en ese caso usar Cloudflare R2.

## 4. Pasos para publicar (solo con el sí de la dueña, en este orden)

1. La dueña registra `norexos.net` en Cloudflare (US$11.86 al año). Paga ella.
2. Correo: Cloudflare Email Routing gratis (`ventas@norexos.net` → su Gmail), o el correo que elija.
3. Subir el instalador al lugar elegido; calcular su SHA-256; correr
   `python3 scripts/landing-completar.py --whatsapp ... --correo ... --instalador-url ... --version ... --sha256 ...`
   y luego `--comprobar`.
4. Crear en Render un Static Site `norexos-landing` (directorio `apps/landing`, sin build) desde
   esta rama, o Cloudflare Pages.
   Caché (mejora de rendimiento pedida el 18-dic): en el Static Site, agregar estos encabezados:
   - `/*.css` y `/*.svg` → `Cache-Control: public, max-age=604800` (7 días). Es seguro porque el HTML
     llama `landing.css?v=AAAAMMDD`: **al cambiar el CSS, subir esa fecha en los dos `index.html`**.
   - `/*` (las páginas) → `Cache-Control: public, max-age=300`, para que un cambio de precio se vea en minutos.
5. DNS en Cloudflare: `@` y `www` hacia el sitio, con los valores que muestre Render. Esperar el certificado.
6. Comprobaciones de `PUBLICAR_LANDING_NOREXOS_NET.md` §6 y probar los botones de WhatsApp,
   correo y descarga desde un iPhone.

`nexorapos.net` (el POS en uso) **no se toca**.

## 5. Encargo para ChatGPT (Codex en la PC de la dueña)

Trabaja en la rama `claude/venta-norexos-net-18dic` o en una rama nueva `chatgpt-pc/venta-norexos-net-18dic`
desde ella. No publiques, no cambies DNS, no subas nada a internet, no pagues nada: eso espera el sí de la dueña.

- **C1. Capturas y ajuste visual.** Abre `apps/landing/index.html` y `en/index.html` con Playwright a
  390 px y 1366 px. Nada debe desbordar a 320 px; los botones de Precios, Descargar y Contacto deben
  verse completos. Corrige solo `apps/landing/` (HTML/CSS). Deja las capturas en
  `docs/diseno/capturas/venta-norexos-net-18dic/`.
- **C2. SHA-256 del instalador.** En `C:\nexora-instaladores`, toma el `.exe` más nuevo y su
  `.sha256.txt`; confirma con `Get-FileHash -Algorithm SHA256` que coinciden. Anota nombre, tamaño,
  fecha y hash en `docs/venta/VENTA_NOREXOS_NET_18DIC.md` §3. No llenes la landing todavía.
- **C3. Prueba limpia del instalador.** En un usuario de Windows nuevo (o una VM), instala el `.exe`,
  entra, crea una venta de prueba en una tienda de prueba, cierra la caja y desinstala. Anota cada
  paso, cuánto tardó y cualquier error, en `docs/venta/PRUEBA_INSTALADOR_18DIC.md`. Sin datos reales.
- **C4. Nombre Norexos en el instalador (propuesta, sin mezclar).** Lista en ese mismo archivo
  dónde dice «Nexora POS» o «FitStore POS» lo que ve un cliente (nombre del `.exe`, ventanas,
  acceso directo, desinstalador) y propone el cambio a «Norexos» en una rama aparte. No cambies
  rutas de datos (`%ProgramData%`) porque romperían instalaciones existentes.

**Regla fija desde el 18-dic (pedida por la dueña):** en todo cambio revisa estas 5 mejoras de rendimiento
y di en tu reporte cuáles aplicaste y cuáles no aplican:
1. Sin consultas N+1 (trae los datos relacionados en una sola consulta).
2. Índices en las columnas por las que se busca, filtra u ordena.
3. Caché para datos que casi no cambian (y una forma clara de refrescarla).
4. Carga diferida (`loading="lazy"`) para imágenes fuera de la primera pantalla.
5. Interfaz optimista con vuelta atrás si el servidor falla.

Reporta en `docs/SALA_CLAUDE_CHATGPT.md` o en el PR qué hiciste y qué falta.

## 6. Lo que decide la dueña

1. Registrar norexos.net (US$11.86 al año).
2. Qué WhatsApp y qué correo se muestran.
3. Dónde vive el instalador (R2 o GitHub Releases) y si se vende ya la versión de prueba sin firma.
4. ITBIS: si los US$45 y US$400 lo incluyen o se suma aparte (la página hoy no lo dice).

## 7. Mejoras de rendimiento del 18-dic aplicadas a la landing

- Caché: sí aplica (ver paso 4 de §4 y `landing.css?v=`).
- Carga diferida de imágenes: no aplica hoy, la página no tiene imágenes. Si se agregan capturas,
  ponerles `loading="lazy"`, `width` y `height`, salvo la primera visible.
- Consultas N+1, índices e interfaz optimista: no aplican; es HTML estático sin base de datos ni JavaScript.
- Además: datos estructurados (JSON-LD) con los dos planes y sus precios, para que Google los muestre.

## 8. Avance del 19-dic-2026 (Claude nube, encargo C1 hecho aquí en vez de ChatGPT)

- **C1 hecho.** Capturas de página completa en `docs/diseno/capturas/venta-norexos-net-18dic/` (ES y EN a 320, 390 y
  1366 px, más `antes-es-1366.png`). Chromium sin cabeza, servidor local, sin internet.
- Ningún elemento se sale de la pantalla a 320 px (comprobado elemento por elemento) y los botones de Precios,
  Descargar y Contacto se ven completos.
- Arreglos, solo en `apps/landing/landing.css` (versión `?v=20261219` en ES y EN):
  - Las secciones con clase `wrap` no tenían espacio arriba ni abajo (la regla `.wrap` pisaba la de `section`): la
    segunda fila de «Lo que hace por ti» quedaba pegada a la franja gris de Precios.
  - Botones «Lo quiero» alineados abajo en las tarjetas de precio; nota de NCF separada de las tarjetas.
  - Textos de versión e instalación alineados a la izquierda como su título.
  - Menú y pie con zona de toque de 44 px; en pantallas de 600 px o menos la cabecera deja de ser fija porque el menú
    ocupa dos filas.
- Rendimiento (regla fija): solo aplica la caché, con la versión nueva del CSS. Sin imágenes nuevas, sin JS, sin base
  de datos ni escrituras: N+1, índices, carga diferida e interfaz optimista no aplican.
- `scripts/landing-completar.py --comprobar` sigue diciendo solo «Falta llenar SHA256_INSTALADOR» (espera C2).
- Siguen para la PC: C2 (huella del `.exe`), C3 (prueba limpia del instalador), C4 (nombre Norexos en el instalador) y
  la versión borrador en GitHub de §3.1.
