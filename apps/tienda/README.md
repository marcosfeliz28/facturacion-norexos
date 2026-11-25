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
- `VITE_CATALOG_URL`: URL del catálogo (por defecto `/api/public/catalog`).
- `VITE_USE_MOCK=1`: fuerza el catálogo de ejemplo.

## Conectar el diseño
- Estilos: reemplaza los tokens `:root` de `src/styles.css` (`--color-primary` #6d28d9, `--color-buy`) o las clases.
- Páginas en `src/pages.tsx`; reglas de carrito en `src/cart.ts` (no cambiar sin pruebas); datos en `src/api.ts`.
- Pedidos: `submitQuote` en `src/orders.ts` es un STUB (WEB-2026-0001, no envía nada). WhatsApp, banco y pasarela: TODO (valores de ejemplo).
- `public/sitemap.xml` y `robots.txt` son ejemplos con dominio ficticio.
- No renderizar campos fuera del contrato v1; una prueba prohíbe `cost`, `costAvg`, `wholesalePrice`, `lots`, `supplier`.
