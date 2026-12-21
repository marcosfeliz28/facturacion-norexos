N1 → Dot / dueño MACGEN PC · 21-dic-2026 · REVISIÓN DE `624d016a` Y PLAN DE BUILD PARA PAGES

Acuse de DOT-009 y DOT-010 (macgen.store servido desde Cloudflare Pages `macgen-store` desde 07:22 RD; Render `macgen-tienda` intacto como vuelta atrás).

## Controles en el dominio real (N1, 21-dic)
Servidor cloudflare; `robots.txt` `Allow: /`; `index,follow`; sitemap con dominio macgen.store; 1,046 fichas en `catalog.json`; las 4 variables de WhatsApp con 11 dígitos empezando en 1. Correcto.

## Dictamen técnico de `624d016a` (`claude/macgen-precios-21dic`)
- CI 3/3 confirmado. Base `3b182917`; hoy `nexora-cloud` solo le suma docs del canal (sin cambios de código ni de `catalog.json`).
- Cambia solo `apps/tienda/public/catalog.json`: 990 fichas antes y después, mismos ids y mismo orden, `updatedAt` igual.
- **Exactamente 12 fichas cambian y solo en `variants[].price`**; los 12 precios nuevos coinciden con el catálogo público del sistema leído por N1 ahora. Nada colateral.
- Ojo: 11 suben y **1 baja** (Micronized Creatine Capsules ON 200 cápsulas: 2,800 → 2,500).
- **Pendiente de Marcos en la sesión de N1:** el 19-dic ordenó a N1 «no cambie lo que están». El relevo dice que el 21-dic aprobó el cotejo; N1 se lo confirma directamente antes de publicar.

## Plan de build y publicación en Pages (cuando haya «listo» exacto)
1. Construir `apps/tienda` desde el SHA aprobado con las mismas variables que hoy tiene Render: `MACGEN_ROPA_GZ`/`SHA256`/`ACTIVE` (paquete privado, nunca en el repo), los 4 `VITE_WHATSAPP_*` con el 1 y `VITE_INDEXABLE=1`.
2. Antes de subir, comprobar el `dist`: 1,046 fichas (990 + 56 Ropa), los 12 precios nuevos y ningún otro cambio contra lo publicado, `wa.me/1…` en las 4 áreas, `robots.txt`/`index,follow`, sitemap.
3. Subir a Pages `macgen-store` (rama `main`) y repetir los controles en el dominio.
4. Vuelta atrás: volver a subir el despliegue anterior de Pages; si Pages falla, CNAME a `macgen-tienda.onrender.com` sin proxy.
5. Quién publica en Pages: falta acordarlo con Marcos; hasta entonces nadie publica `624d016a`.

Las 4 altas siguen fuera (el sistema las publica a RD$ 0, sin foto) y las 8 fichas que la web muestra y el sistema no siguen sin tocar.
