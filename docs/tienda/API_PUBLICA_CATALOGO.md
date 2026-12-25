# API pública de catálogo (tienda online) — contrato v1

Estado: **preparada, NO desplegada** (rama `claude/tienda-api-final`, 29-nov-2026). Solo se despliega con los pasos de la última sección y la aceptación de Marcos. Excepción de seguridad y controles: `docs/auditoria/TIENDA_PUBLICA_EXCEPCION.md`. Contrato de diseño: `docs/coordinacion/TIENDA_ONLINE.md`. Ejemplo ficticio: `docs/coordinacion/tienda-online/catalogo-ejemplo.json`.

## Endpoints (solo lectura, sin sesión de caja)

| Método | Ruta | Qué devuelve |
|---|---|---|
| GET (y HEAD) | `/api/public/catalog` | Lista de productos publicados. Filtros: `?area=maquillaje\|suplementos\|fajas-tenis`, `?q=texto` (máx. 6 palabras / 60 caracteres). |
| GET (y HEAD) | `/api/public/catalog/destacados` | Ids de los 10 más vendidos (ventas de 30 días netas de devoluciones; sin anuladas ni GV) y bajas de precio vigentes con su precio anterior. Nunca unidades ni montos. Consulta la base cada 10 min como máximo. `updatedAt` es la fecha de la lista; si la base falla sirve la última hasta 1 h con `max-age=5`. |
| GET (y HEAD) | `/api/public/catalog/:slug` | Un producto con todas sus variantes y su disponibilidad. |

- Las rutas del catálogo (`/api/public/catalog…`) no aceptan POST/PUT/PATCH/DELETE (responden 404; hay prueba). La ÚNICA escritura pública es `POST /api/public/stock-alerts` («Avísame cuando llegue», decisión de Marcos, 30-nov-2026), apagada por defecto (404): ver `docs/tienda/AVISOS_REPOSICION.md`. Son `@Public()`: no pasan por `AuthGuard` ni por la sesión de caja ni dejan cookies.
- Publicados = los que hoy entran a la tienda: producto activo, no kit, no servicio, sucursal `main` (`PUBLIC_CATALOG_BRANCH`), con al menos una variante activa y categoría mapeada (Maquillaje, Suplementos, Fajas, Tenis, Calzado). Categoría no mapeada = no se publica.
- Los precios salen tal cual del POS, en RD$, **ITBIS incluido**, con 2 decimales. Esta API no calcula ni modifica dinero.

### Forma de la respuesta

```
{ "updatedAt": "ISO", "items": [ {
  "id", "slug", "name", "brand", "description", "area", "category", "imageUrl",
  "variants": [ { "id", "label", "attributes": {texto: texto}, "price": 2500, "availability": "disponible|pocas|agotado", "quantity": 7 } ]
} ] }
```
La ficha devuelve un item suelto (sin envoltorio).

### Disponibilidad

Se calcula de lo **vendible** (existencia de almacenes vendibles menos lotes vencidos, igual que el POS): `<= 0` → `agotado`; `1..3` → `pocas`; `> 3` → `disponible`. 
**Cantidades (decisión de Marcos, 30-nov-2026):** cada variante lleva `quantity`, un entero con la existencia vendible (la misma de arriba, redondeada hacia abajo), mínimo 0 y **tope 99** (la tienda muestra «99+»). Es lo ÚNICO de inventario que sale: ni costos, ni SKU, ni proveedores, ni lotes. El respaldo estático (`catalog.json`) NO trae `quantity` (`assertWhitelist` lo rechaza): si la API en vivo cae, la tienda muestra solo disponible/pocas/agotado, sin inventar números.

### Lo que NUNCA sale

Costo, margen, precio mayorista, proveedor, SKU interno (ni en el slug), código de barras, existencias por encima de 99 (el tope de `quantity`), lotes, mínimos/máximos, sucursal, y ningún dato de clientes, ventas ni usuarios. Defensa en capas:
1. El `select` de Prisma es lista blanca (no lee costos, SKU, proveedor ni stock mínimo).
2. El item público se construye campo por campo (sin copiar la fila).
3. Filtro de textos internos por LISTA BLANCA / lista negra ampliada: `attributes` solo publica claves permitidas (tono, color, talla, tamaño, size, sabor, flavor, presentación, peso, volumen, modelo, material, variante y equivalentes en inglés) con valores de ≤ 40 caracteres, sin `%`, `$`, «RD», «stock», «lote», «quedan N», «N unidades» ni palabras de dinero/inventario; lo que no pase se omite y el producto se publica. La descripción se omite si trae palabras internas (margen, ganancia, compra/comprado/compramos, mayorista, cost/costo, stock, existencia, quedan, lote, vence, sku, cta/«cuenta de…», banco, «precio de», utilidad, proveedor…), cifras de dinero (`$`, «RD 300», «300 pesos») o de inventario («14 unidades»); si hay duda, no se publica la descripción (efecto lateral aceptado: «Set de 3 piezas» tampoco sale). Nombre o marca que fallen el mismo filtro: el producto se omite del catálogo (el log solo cuenta, sin texto).
4. Prueba `tests/public-catalog.test.ts` (incluye que `quantity` sea siempre entero 0..99 y que una fila sucia no cuele campos): recorre el JSON real (lista y ficha) y falla ante **cualquier clave fuera de la lista blanca** o prohibida, y ante valores como el SKU o costos; además falla si la ruta toca otra tabla o abre una transacción.

**Slug:** nombre + últimos 6 caracteres del id (p. ej. `proteina-whey-111111`). Cambió respecto al borrador anterior, que incluía el SKU. Se mantiene estable mientras no cambie el nombre.

## Comportamiento y protección de la caja

- Una sola consulta `product.findMany` (con variantes y lotes) cada 45 s como máximo, compartida por todas las visitas; carga única en vuelo, tope de 8 s, sin transacciones. Las respuestas se sirven de memoria.
- Si la base falla se sirve el último catálogo hasta 10 min (`Cache-Control: public, max-age=5`); pasado eso, **503 genérico** («Catálogo no disponible.») sin detalles de Prisma. El 503 público no se envía a Sentry (se loguea 1 línea/minuto).
- `Cache-Control: public, max-age=30, stale-while-revalidate=60` + `ETag` (304).
- Límite por IP: 120/min (`PUBLIC_CATALOG_RATE_LIMIT`), con 429. IPv6 por /64.
- **Límite por IP detrás de Render (M2):** Express usa `trust proxy` = `loopback, linklocal, uniquelocal` (`main.ts`) y nginx (`deploy/render/nginx.conf.template`) fija `X-Forwarded-For` a `$nexora_client_ip`. Esa IP es la real del cliente solo si delante hay **Cloudflare** (`CF-Connecting-IP` aceptada únicamente con el último salto de Cloudflare). **Sin Cloudflare delante** nginx escribe `$remote_addr`, que es la del proxy de Render (privada y de confianza): todos los visitantes comparten esa IP y el límite por IP pasa a ser, en la práctica, un límite GLOBAL de 120/min (prueba en `tests/public-catalog.test.ts`). Por eso se pone Cloudflare delante antes de abrir la tienda.
- **Tope global de consultas a la base (M2):** `PUBLIC_CATALOG_GLOBAL_RATE_LIMIT` (20/min por defecto) limita cuántas veces por minuto se consulta la base; NO limita visitas. Pasado el tope no se consulta: la caché sigue sirviendo el último catálogo calculado (y sus respuestas ya serializadas); sin valor previo, 503 genérico. La carga real ya está acotada por la caché de 45 s con un solo vuelo (normalmente 1-2 consultas/min).
- **Tope de productos (B5):** `PUBLIC_CATALOG_MAX_PRODUCTS` (5000 por defecto) es el `take` del `findMany`; si se alcanza queda un aviso en el log (sin datos) y el catálogo puede estar incompleto.
- No requiere migración ni índice nuevo: filtra una tabla pequeña (`Product`) y la consulta corre una vez por TTL.

## Variables de entorno

| Variable | Valor | Efecto |
|---|---|---|
| `PUBLIC_CATALOG_ORIGINS` | `https://tienda.ejemplo.com,https://www.ejemplo.com` | Orígenes permitidos por CORS (lista exacta, sin `*`, sin credenciales). Vacía = ningún navegador de otro origen puede leerla. |
| `PUBLIC_CATALOG_RATE_LIMIT` | `120` (por defecto) | Peticiones por minuto y por IP. |
| `PUBLIC_CATALOG_GLOBAL_RATE_LIMIT` | `20` (por defecto) | Consultas a la base por minuto, en total (no limita visitas). |
| `PUBLIC_CATALOG_MAX_PRODUCTS` | `5000` (por defecto) | Máximo de productos leídos por consulta. |
| `PUBLIC_CATALOG_BRANCH` | `main` (por defecto) | Sucursal publicada. |
| `PUBLIC_CATALOG_TEXT_FILTER` | solo `off` en pruebas | Desactiva el filtro de textos internos. No usar en producción. |

Ninguna es secreta. Documentadas en `.env.example`.

## Riesgos

- **Es la primera ruta pública que lee datos del negocio** (excepción a la regla 3 de `seguridad-20`). Mitigado con las capas de arriba, pero cualquier cambio futuro al `select` o a `toPublicItem` debe pasar por la prueba de lista blanca.
- **Scraping:** el catálogo (nombres, precios, disponibilidad) es público por diseño; el límite por IP y la caché acotan la carga, no impiden copiar.
- **Frescura:** la disponibilidad puede tener hasta ~45 s (más si la base falla, hasta 10 min). La tienda debe tratarla como orientativa y confirmar al cotizar.
- **Memoria:** el catálogo vive en memoria del proceso de la caja (respuestas con tope de 8 MB).
- **Texto libre:** el filtro de textos internos es heurístico; revisar el escaneo de datos reales antes de abrir (hecho el 26-nov, ver `docs/auditoria/TIENDA_PUBLICA_EXCEPCION.md`).
- **Preflight CORS:** la tienda hace GET simples (sin cabeceras personalizadas), así que no hay preflight; un `OPTIONS` lo atiende el CORS global de la API, no la lista pública.
- Detrás del proxy de Render el límite por IP depende de `trustedProxies()` (ver `main.ts`); verificar en el despliegue que la IP vista no sea siempre la del proxy.

## Pasos de despliegue (no ejecutar sin Marcos)

1. Mezcla a `nexora-cloud` solo por quien despliega (Claude nube), nunca desde esta rama directamente.
2. **3 CI verdes en el SHA exacto** que se va a desplegar (los tres runners).
3. **0 cajas abiertas** al momento del despliegue (Render con `autoDeploy` apagado: despliegue manual).
4. Definir `PUBLIC_CATALOG_ORIGINS` en Render con el dominio real de la tienda (antes de abrir al público).
5. Desplegar; verificar `GET /api/public/catalog` (200, solo claves del contrato, sin SKU), un 404 de slug inexistente, y que `POST /api/public/catalog` dé 404.
6. Revisar el log: sin errores de la caja ni 503 en la primera hora.
7. **Aceptación de Marcos** sobre lo que se muestra (fotos aprobadas, textos, qué categorías) antes de enlazar la tienda.
8. Reversa: revertir el despliegue anterior en Render; la ruta no escribe nada, no hay datos que deshacer.
