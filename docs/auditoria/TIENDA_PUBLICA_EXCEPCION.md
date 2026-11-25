# Excepción a seguridad-20 punto 3: catálogo público de la tienda online

Fecha: 2026-11-25 · Norexos 1 · Orden de Marcos (tienda online, F1).

Las rutas públicas eran solo login, refresh, change-password, health y el retorno de Drive. Se añaden **dos** rutas `@Public()`, solo `GET`, solo lectura:

- `GET /api/public/catalog` (`?area=maquillaje|suplementos|fajas-tenis`, `?q=texto`)
- `GET /api/public/catalog/:slug`

**Por qué:** la tienda pública necesita el catálogo sin sesión; no hay forma de venderle a un visitante anónimo con token.

**Controles que la compensan**

1. Lista blanca con `select` explícito (`PUBLIC_PRODUCT_SELECT`), sin `include` ni `safe()`. Nunca sale costo, mayorista, lotes, proveedor, mínimos/máximos, sucursal ni cantidades exactas (solo `disponible | pocas | agotado`).
2. Solo productos y variantes `active`, solo categorías mapeadas en `public-catalog-config.ts` (Maquillaje, Suplementos, Fajas, Tenis, Calzado). Kits y servicios no se publican. Ropa deportiva y accesorios no, por ahora.
3. Límite por IP (`PUBLIC_CATALOG_RATE_LIMIT`, 120/min) con la IP de `trustedProxies` (main.ts).
4. CORS solo para `PUBLIC_CATALOG_ORIGINS` (lista explícita; sin `*`; sin credenciales). Sin la variable, no hay permiso cruzado.
5. Caché en memoria de 45 s (una sola consulta a la base por ventana), ETag y `Cache-Control: public, max-age=30, stale-while-revalidate=60`.
6. Error de base de datos = `503 Catálogo no disponible.` sin detalle; `area` inválida = 400; `q` limitada a 100 caracteres y filtrada en memoria (sin SQL).
7. `imageUrl` solo si es `http(s)://` o ruta propia (se descartan `data:` y `javascript:`).
8. Pruebas: `tests/public-catalog.test.ts` falla si aparece cualquier clave prohibida, fija el contrato exacto, el límite de tasa y que las rutas internas sigan dando 401.

**Pendiente de Marcos antes de publicar:** confirmar que puede mostrar las fotos (`imageUrl`) y los precios en internet.

**Requisito previo al despliegue (infraestructura, no es código):** poner delante de `/api/public/` un límite de peticiones en Cloudflare y/o nginx (por IP, con la cabecera real del cliente). El límite de la API es por IP (IPv6 agrupado por /64) y vive en el mismo proceso que la caja; no sustituye al de borde. Sin ese límite, no publicar.

## Antes de publicar

1. **Escanear `description` y los atributos de variante con datos reales** (son texto libre): buscar costo, proveedor, números sueltos, «ubic», «bodega», teléfonos o notas internas. Mostrarle una muestra a la dueña y que ella apruebe antes de abrir la ruta. Lo que aparezca se corrige en el sistema (con su orden), no en el código.
2. **Umbral de «pocas»** (`LOW_STOCK_MAX`, 3): quien consulte seguido puede inferir movimiento de ventas viendo cuándo un producto pasa de «disponible» a «pocas» o «agotado». Riesgo aceptado.
