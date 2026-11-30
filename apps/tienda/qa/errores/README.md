# QA de errores de la tienda (30-nov)

Scripts Playwright (ESM, Node 22) que atacan la tienda compilada. No modifican código de la app. Playwright se resuelve con
`require('playwright')` o con la variable `PLAYWRIGHT_PATH`.

## Preparación (desde la raíz del repo)

```bash
pnpm install --filter "@fitstore/tienda..." --frozen-lockfile --ignore-scripts
pnpm --filter @fitstore/tienda build            # build por defecto -> apps/tienda/dist

cd apps/tienda
OUT=/ruta/fuera/del/repo                         # los builds instrumentados no se versionan

# Build con API falsa y números de WhatsApp 555 de prueba (VITE_* se incrustan al compilar)
VITE_CATALOG_API_URL=http://localhost:4180/api/public/catalog \
VITE_WHATSAPP_MAQUILLAJE="+1 809 555 0111" VITE_WHATSAPP_SUPLEMENTOS="+1 809 555 0112" VITE_WHATSAPP_FAJAS_TENIS="+1 809 555 0113" \
  npx vite build --outDir $OUT/dist-live --emptyOutDir
cp -r public/products $OUT/dist-live/ 2>/dev/null || true

# Build con contacto de ventas de Norexos de prueba
VITE_NOREXOS_WHATSAPP="+1 809 555 0199" VITE_NOREXOS_CORREO="ventas@example.com" \
  npx vite build --outDir $OUT/dist-nx --emptyOutDir

# Servidores (strictPort: si el puerto está ocupado, falla en vez de moverse a otro build)
npx vite preview --port 4174 --strictPort &                        # build por defecto
npx vite preview --outDir $OUT/dist-live --port 4175 --strictPort &
npx vite preview --outDir $OUT/dist-nx   --port 4176 --strictPort &
node qa/errores/fake-api.mjs &                                     # API falsa en 4180 (modos: /__mode/<ok|503|429|500|slow|hang|corrupt|empty|obj|html|badshape>)
```

Comprobar que se sirve el build propio: el nombre `assets/index-*.js` de `curl localhost:4174/` debe coincidir con `dist/assets`.

## Ejecución

```bash
bash qa/errores/run-all.sh      # reinicia resultados.jsonl, corre 01..08 y imprime el resumen por área
node qa/errores/01-flujos.mjs   # o un script suelto (añade a resultados.jsonl)
```

Variables: `QA_BASE` (4174), `QA_BASE_LIVE` (4175), `QA_BASE_NX` (4176), `QA_API` (4180), `QA_OUT` (capturas), `QA_RESULTS`.

| Script | Área |
| --- | --- |
| 01-flujos | Flujos completos por área y variantes (catálogo sintético vía API falsa) |
| 02-hostiles | Búsquedas, slugs, rutas, parámetros, cantidades, localStorage manipulado, formulario y enlace de WhatsApp |
| 03-red | catalog.json y API en vivo rotos, sin conexión, lentitud, fotos 404, datos obsoletos del carrito |
| 04-carga | 963 productos, memoria, desplazamiento, Inicio en móvil con CPU lenta y 3G |
| 05-teclado-a11y | Teclado, foco, nombres, contraste, movimiento reducido, alto contraste, reflow |
| 06-consola-barrido | Consola en todas las pantallas y en las 963 fichas |
| 07-norexos | Página /norexos |
| 08-extra | Varias pestañas, almacenamiento bloqueado, sin JS, anchos intermedios, apaisado |
| 09-evidencias | Solo capturas enfocadas (precio obsoleto, borrado de cantidad); no suma pruebas |
| 10-busqueda-acentos | Búsqueda con y sin tildes y mayúsculas |

`vite preview` no aplica la CSP ni los rewrites de `render.tienda.yaml`: lo que depende de ellos NO queda probado aquí.
