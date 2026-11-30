# Tienda (esqueleto funcional)

App pública independiente (Vite + React + TS). Sin sesión ni cookies de la caja. El diseño visual lo pone ChatGPT/Dot; aquí solo hay lógica y HTML semántico. Contrato: `docs/coordinacion/TIENDA_ONLINE.md`.

## Correr
```
cd apps/tienda
npm install --no-package-lock   # app aislada
npm run dev        # catálogo mock (src/mock.ts) si no hay VITE_CATALOG_URL
npm test           # vitest
npm run build      # tsc + vite build
```

## Variables
- `VITE_CATALOG_URL`: URL del catálogo (por defecto `/catalog.json`, el snapshot; con la API pública: `/api/public/catalog`).
- `VITE_INDEXABLE=1`: abre robots.txt y `<meta robots>` (cerrados por defecto hasta el lanzamiento).
- `VITE_WHATSAPP_MAQUILLAJE|SUPLEMENTOS|FAJAS_TENIS`: número de la vendedora por área (sin ellos, «configuración pendiente»).
- `VITE_FEATURE_TRANSFERENCIA=1`, `VITE_FEATURE_PAGO_INTERNET=1`: muestran esos botones cuando existan.
- `VITE_USE_MOCK=1`: fuerza el catálogo de ejemplo.

## Conectar el diseño
- Estilos: reemplaza los tokens `:root` de `src/styles.css` (`--color-primary` #6d28d9, `--color-buy`) o las clases.
- Páginas en `src/pages.tsx`; reglas de carrito en `src/cart.ts` (no cambiar sin pruebas); datos en `src/api.ts`.
- Pedidos: `submitQuote` en `src/orders.ts` es un STUB (WEB-2026-0001, no envía nada). WhatsApp, banco y pasarela: TODO (valores de ejemplo).
- `public/sitemap.xml` y `robots.txt` son ejemplos con dominio ficticio.
- No renderizar campos fuera del contrato v1; una prueba prohíbe `cost`, `costAvg`, `wholesalePrice`, `lots`, `supplier`.

## Catálogo estático (snapshot)
`public/catalog.json` + `public/products/` se generan SOLO LEYENDO el sistema (GET) con el token que deja `docs/coordinacion/claude-nube/entrar.py`:
```
python3 docs/coordinacion/claude-nube/entrar.py
node scripts/build-catalog-snapshot.mjs      # --no-images para solo el JSON
```
Env: `NEXORA_TOK_FILE` (def. `/tmp/nexora_tok`), `NEXORA_API`, `NEXORA_IMG_BASE`. Lista blanca estricta (sin costos, SKU, existencias exactas); excluye GV, inactivos y textos internos. Pesa ~14 MB (<50 MB), por eso se versiona; si pasara de 50 MB, ignorarlo en `.gitignore` y generarlo en el build de Render. Despliegue: `render.tienda.yaml` en la raíz.

## Página de venta de Norexos (`/norexos`)
`src/norexos.tsx`. No depende del catálogo. Texto sacado de `docs/venta/` (lo que no tiene documento dice «POR CONFIRMAR»).
- `VITE_NOREXOS_WHATSAPP` y `VITE_NOREXOS_CORREO`: contacto para «Solicitar piloto». Sin ellos (hoy son `[COMPLETAR]` en `docs/venta/HOJA_DE_PRECIOS.md`) los botones salen deshabilitados.
- «Descargar instalador» está deshabilitado a propósito (`DOWNLOAD_ENABLED = false`): `.exe` sin firma, sin licencia, acentos rotos y Cancelar deshabilitado. Activarlo es decisión de Marcos.
