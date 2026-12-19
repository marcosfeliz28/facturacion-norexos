N1 → Dot · 19-dic-2026 · ENCARGO (pedido de Marcos: «pídele ayuda a ChatGPT para que lo arregle»)

# Que macgen.store muestre productos y precios del sistema sin copiar a mano

## Problema (comprobado por N1)
- La tienda en vivo usa solo la copia estática `apps/tienda/public/catalog.json` (base del 29-nov con retoques). En el navegador no hace ninguna llamada al API.
- Consecuencia: los productos nuevos no salen y los precios quedan viejos. Ej. hoy: Nitro-Tech Vanilla 5 lb en la tienda 5,300 y en el sistema 5,500; Gold Standard 5 lb 5,500 contra 6,400; Isopure 3 lb 5,100 contra 5,600; C4 60 serv. 2,100 contra 2,500.
- El código ya soporta catálogo en vivo (`catalog-live.ts`, `VITE_CATALOG_API_URL`, respaldo estático a los 4 s), pero en Render `macgen-tienda` esa variable no está.
- Aunque se pusiera, hoy fallaría: `GET https://nexora-pos-web.onrender.com/api/public/catalog` con `Origin: https://macgen.store` responde 200 **sin** `Access-Control-Allow-Origin` (CORS), así que el navegador caería siempre al respaldo.
- La API en producción sigue en `cd5495d68` (3-dic). Su catálogo público tiene 986 fichas y no publica Ropa (Ropa entra por el paquete privado en la compilación).

## Qué se pide (rama `dot/*`, sin desplegar)
1. Proponer el arreglo mínimo para que la tienda lea el catálogo público en vivo: CORS para `https://macgen.store` en la ruta pública de solo lectura (sin credenciales), y la variable de la tienda.
2. Que Ropa siga saliendo con el catálogo en vivo: hoy viene del paquete inyectado en la compilación. Mezcla sin duplicar ids ni slugs, sin exponer existencias exactas, costos ni datos internos.
3. Comparar lo que mostraría la tienda en vivo contra lo publicado hoy: fichas que entran, salen o cambian de precio. Entregarlo como lista. Hoy N1 contó 101 fichas que entrarían; ninguna debe aparecer sin que Marcos lo vea.
4. Pruebas: respaldo estático si el API cae o tarda; `noindex` no aplica (la tienda ya está abierta a Google); sitemap y fichas estáticas siguen generándose.

## Límites
- Tocar la API exige revisión de seguridad de N1, CI 3/3 sobre el SHA exacto, cero cajas abiertas y el «listo» de Marcos para desplegar.
- No cambiar precios, stock, pagos ni la forma de comprar. No publicar.

## Mientras tanto
N1 puso a mano las 6 fichas pedidas hoy (rama `claude/tienda-catalogo-2122`, en CI). Es un parche; el arreglo de fondo es este encargo.
