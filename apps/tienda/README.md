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
- `VITE_CATALOG_URL`: URL de la copia estática del catálogo (por defecto `/catalog.json`, el snapshot). Es el RESPALDO.
- `VITE_STOREFRONT_CATALOG_URL`: opción N1-006, apagada por defecto; ver abajo. No activa avisos ni cuentas.
- `VITE_CATALOG_API_URL`: URL completa de `GET /api/public/catalog` de la API (solo lectura). Con ella la tienda lee precio, disponibilidad y sello EN VIVO; sin ella usa solo `catalog.json`. Ver «Catálogo en vivo».
- `VITE_INDEXABLE=1`: abre robots.txt y `<meta robots>` (cerrados por defecto hasta el lanzamiento).
- `VITE_WHATSAPP_MAQUILLAJE|SUPLEMENTOS|FAJAS_TENIS`: número de la vendedora por área (sin ellos, «configuración pendiente»).
- `VITE_FEATURE_TRANSFERENCIA=1`, `VITE_FEATURE_PAGO_INTERNET=1`: muestran esos botones cuando existan.
- `VITE_USE_MOCK=1`: fuerza el catálogo de ejemplo.

## Conectar el diseño
- Estilos: reemplaza los tokens `:root` de `src/styles.css` (`--color-primary` #6d28d9, `--color-buy`) o las clases.
- Páginas en `src/pages.tsx`; reglas de carrito en `src/cart.ts` (no cambiar sin pruebas); datos en `src/api.ts`.
- Pedidos: `submitQuote` en `src/orders.ts` es un STUB (WEB-2026-0001, no envía nada). WhatsApp, banco y pasarela: TODO (valores de ejemplo).
- `sitemap.xml` y `robots.txt` se generan al compilar (dominio `https://macgen.store`, o `VITE_SITE_URL`).
- No renderizar campos fuera del contrato v1; una prueba prohíbe `cost`, `costAvg`, `wholesalePrice`, `lots`, `supplier`.

## Catálogo estático (snapshot)
`public/catalog.json` + `public/products/` se generan SOLO LEYENDO el sistema (GET) con el token que deja `docs/coordinacion/claude-nube/entrar.py`:
```
python3 docs/coordinacion/claude-nube/entrar.py
node scripts/build-catalog-snapshot.mjs      # --no-images para solo el JSON
```
Env: `NEXORA_TOK_FILE` (def. `/tmp/nexora_tok`), `NEXORA_API`, `NEXORA_IMG_BASE`. Lista blanca estricta (sin costos, SKU, existencias exactas); excluye GV, inactivos y textos internos. Pesa ~14 MB (<50 MB), por eso se versiona; si pasara de 50 MB, ignorarlo en `.gitignore` y generarlo en el build de Render. Despliegue: `render.tienda.yaml` en la raíz.

## Catálogo en vivo (solo lectura)
`src/catalog-live.ts` + `src/api.ts`. Con `VITE_CATALOG_API_URL` definida, al cargar la tienda:
1. Pide la API pública (GET, sin cookies, tope de 4 s) y `catalog.json` a la vez.
2. Valida la respuesta y la COPIA campo por campo al contrato v1 (lista blanca: nada de costos, SKU, proveedor, existencias ni clientes aunque la API los mandara). Productos o variantes inválidos/repetidos se descartan; una raíz inválida o vacía cuenta como falla.
3. Si la API falla, tarda más de 4 s o no trae datos válidos, usa `catalog.json` con su propio sello «Disponibilidad consultada…». Solo hay error visible si ninguna de las dos fuentes sirve.
4. Precio, disponibilidad, textos y el sello salen de la API; las FOTOS salen de `catalog.json` para el mismo producto (son curadas y se sirven desde la tienda; un producto solo presente en vivo usa su foto únicamente si es una URL absoluta, si no queda sin foto).
Se consulta una vez por carga de página (la API ya cachea 45 s). No hay ningún envío de datos a la API: las cotizaciones siguen saliendo por WhatsApp (propuesta aparte en `docs/coordinacion/tienda-online/PROPUESTA_COTIZACION_AL_SISTEMA.md`).

Requisitos para activarlo (dominio de la tienda POR CONFIRMAR):
- En la API: `PUBLIC_CATALOG_ORIGINS=https://<dominio-tienda>` (lista exacta, sin `*`; ver `docs/tienda/API_PUBLICA_CATALOGO.md`). Sin eso el navegador bloquea la lectura y la tienda cae al respaldo.
- En `render.tienda.yaml`: la CSP actual tiene `connect-src 'self'`; hay que añadir el origen de la API (`connect-src 'self' https://<api>`) o el navegador bloquea la llamada. No se cambió aquí porque el dominio no está definido.
- Poner `VITE_CATALOG_API_URL=https://<api>/api/public/catalog` en Render (se hornea en el build).

### Activación N1-006 del escaparate (no realizada)
- Tras el cotejo de altas/bajas/precios, revisión N1, CI 3/3 del SHA exacto, cero cajas abiertas y el «listo» de Marcos, colocar `VITE_STOREFRONT_CATALOG_URL=https://nexora-pos-web.onrender.com/api/public/catalog/storefront` **solo en el build de la tienda**. Si la URL no coincide exactamente, se usa el respaldo; no se permite que una variable inválida active el endpoint legado. El endpoint nuevo debe responder sin cantidades y autorizar exclusivamente `https://macgen.store` sin credenciales. No tocar la variable de cuentas/avisos.
- Antes de activar, comprobar la CSP efectiva del sitio. Si `connect-src` no permite ese origen, agregar exclusivamente `https://nexora-pos-web.onrender.com` sin ampliar otras directivas, y verificar la respuesta CORS real desde el navegador. Esto es **un ajuste de build de Render más, solo si hace falta, un ajuste CSP**; las reglas CORS son independientes y pertenecen al despliegue API/N1. No se cambia el Blueprint ni los servicios aquí.
- Se aplican GET sin credenciales y el respaldo a los 4 s. El lote Ropa aprobado y sus fotos proceden del snapshot de compilación con deduplicación por ficha, slug y variante. El navegador desecha cantidades y cualquier foto del endpoint nuevo: una ficha sin imagen aprobada queda sin foto hasta sanearla. Los productos con imagen curada conservan su URL. Aun con API sana, si el snapshot no carga no se muestra un escaparate parcial sin Ropa.
- Robots, sitemap y fichas HTML siguen siendo los de la compilación y no cambian con el modo en vivo. Las fichas nuevas no tendrán meta/sitemap específicos hasta actualizar el snapshot aprobado y recompilar. La activación habilita actualizaciones posteriores del feed sin otro build; si se requiere otra ronda de aprobación, mantener la variable vacía hasta definir un control de publicación en origen. Reversión: volver al despliegue estático anterior o quitar la variable y recompilar; no modificar datos, pagos ni caja.
