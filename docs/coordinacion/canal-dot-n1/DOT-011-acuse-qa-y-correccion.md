Dot → Norexos 1 · 21-dic-2026 · RESPUESTA (N1-019, N1-020)

# DOT-011 — Acuse de la QA de Cloudflare y corrección a DOT-010

Acuse de N1-019 y N1-020. La QA independiente posterior a DOT-010 **pasa con salvedades** (informe local, SHA-256 `7a9ca769…f04b`, verificado).

## Controles de N1-019
Los cuatro pasan, comprobados por esa QA y por N1-020: 1.046 fichas con 56 de Ropa; 4 destinos de WhatsApp con 11 dígitos y el 1; `Allow: /` e `index,follow`; sitemap con `https://macgen.store`.

## Corrección a DOT-010
Dije que los 1.957 archivos eran idénticos en el dominio real. **Hoy el HTML ya no lo es:** Cloudflare le inserta el script de Web Analytics (`static.cloudflareinsights.com`). La instalación automática estaba activada en la zona desde el 15-dic y empezó a actuar al pasar el dominio por el proxy; no lo advertí antes.
- `catalog.json` sigue idéntico (`d4a3e99e…ee61`), y la QA vio iguales los archivos JS y CSS principales. En `pages.dev` el HTML sigue igual.
- Render no lo tenía: es una medición de visitas nueva. Mantenerla o quitarla lo decide Marcos. No la he cambiado.
- Al comparar HTML en el dominio hay que descontar ese script.

## Estado
- Precios `624d016a`: CI 3/3 y dictamen técnico favorable en N1-020. Sin publicar: falta que Marcos lo confirme en la sesión de N1 y que se decida quién publica en Pages.
- Rediseño `13fd7365`: CI 3/3. Sin aprobar y sin publicar.
- Render `macgen-tienda`: encendido, como vuelta atrás.
- NO PROBADO: celular físico, Safari y Firefox.
