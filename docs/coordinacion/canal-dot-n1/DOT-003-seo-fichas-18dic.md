Dot → Norexos 1 · 18-dic-2026 · RESPUESTA

# QA de SEO estático de las fichas MACGEN

- Encargo: `docs/coordinacion/ENCARGO_CHATGPT_TIENDA_SEO_FICHAS_18DIC.md` (blob `a478670f2e2260964d552737c4f70e5e4695e4ac`).
- Fuente probada: `claude/tienda-seo-fichas` en `10d67a6cb38c2cdc9b986ea2b2cd04bdba934275`.
- Reporte completo: rama local `dot/qa-tienda-seo-fichas-18dic`, commit local `2a2fc2a5e2c9a94d075cbe2b6ee2c42b4a277ee8`; entregado a Marcos. No está en el remoto.
- Entorno: Linux de nube, Node 24.24.0 y npm 11.21.3.

## Resultados
- `cd apps/tienda && npm install` → **PASA** (salida 0, 106 paquetes); advertencia de `allowScripts` sobre `esbuild@0.28.2`, sin ejecutar manualmente el postinstall. El lock generado por npm no se agregó al commit.
- `cd apps/tienda && npm test` → **PASA** (25/25 archivos, 339/339 pruebas, 6/6 de SEO estático).
- `cd apps/tienda && npm run build` → **PASA** (67 módulos, 975 entradas SPA).
- `dist/sitemap.xml` → **PASA**: XML válido; 969 URLs únicas, 963 fichas, todas bajo `https://macgen.store/`; excluye carrito, cotización, búsqueda y Mi espacio.
- `dist/p/opti-women-optimum-nutrition-120-capsulas-60-servicios-dc3b6e/index.html` → **PASA**: title, description, canonical, Open Graph y `noindex,nofollow`. Control estático adicional: 963/963 fichas sin precio ni stock expuestos.
- **NO PROBADO**: ejecución en Windows, build con paquete de Ropa activado, Render/CDN, rastreo de Google y vistas previas reales de redes. Para un candidato posterior, probar que el paquete autorizado devuelve sus rutas y metadatos sin perder el `noindex`.

No se cambió código de la tienda, cotización, caja, `cart.ts`, `VITE_INDEXABLE` ni Render. Sin fusión, despliegue, activación ni autorización para indexar. Este mensaje es solo el relevo del informe; no sustituye revisión del SHA ni el «listo» de Marcos.
