# Excepción a seguridad-20 punto 3: catálogo público de la tienda online

Fecha: 2026-11-25 · Norexos 1 · Orden de Marcos (tienda online, F1).

Las rutas públicas eran solo login, refresh, change-password, health y el retorno de Drive. Se añaden **dos** rutas `@Public()`, solo `GET`, solo lectura:

- `GET /api/public/catalog` (`?area=maquillaje|suplementos|fajas-tenis`, `?q=texto`)
- `GET /api/public/catalog/:slug`

**Por qué:** la tienda pública necesita el catálogo sin sesión; no hay forma de venderle a un visitante anónimo con token.

**Controles que la compensan**

1. Lista blanca con `select` explícito (`PUBLIC_PRODUCT_SELECT`), sin `include` ni `safe()`. Nunca sale costo, mayorista, lotes, proveedor, mínimos/máximos ni sucursal. De las existencias solo sale `disponible | pocas | agotado` y, por decisión de Marcos (30-nov-2026), `quantity`: entero 0..99 por variante (la tienda muestra «99+»); nada más del inventario.
2. Solo productos y variantes `active`, solo categorías mapeadas en `public-catalog-config.ts` (Maquillaje, Suplementos, Fajas, Tenis, Calzado). Kits y servicios no se publican. Ropa deportiva y accesorios no, por ahora.
3. Límite por IP (`PUBLIC_CATALOG_RATE_LIMIT`, 120/min) con la IP de `trustedProxies` (main.ts).
4. CORS solo para `PUBLIC_CATALOG_ORIGINS` (lista explícita; sin `*`; sin credenciales). Sin la variable, no hay permiso cruzado.
5. Caché en memoria de 45 s (una sola consulta a la base por ventana y una sola en vuelo aunque tarde; el valor anterior solo sirve 10 min y luego 503), respuestas serializadas con tope de 200 claves y 8 MB, ETag solo de `items` y `Cache-Control: public, max-age=30, stale-while-revalidate=60`.
6. Error de base de datos = `503 Catálogo no disponible.` sin detalle; `area` inválida = 400; `q` limitada a 60 caracteres y 6 palabras, normalizada (clave de caché por palabras plegadas) y filtrada en memoria (sin SQL).
7. `imageUrl` solo si es `http(s)://` o ruta propia (se descartan `data:` y `javascript:`).
8. Pruebas: `tests/public-catalog.test.ts` falla si aparece cualquier clave prohibida, fija el contrato exacto, el límite de tasa y que las rutas internas sigan dando 401.

**Adenda 30-nov-2026 (decisión de Marcos): avisos de reposición.** Se añade UNA escritura pública, `POST /api/public/stock-alerts` («Avísame cuando llegue»), más `GET .../status` y, para confirmar y darse de baja, páginas `GET` (solo muestran un botón; los escáneres de enlaces no cambian nada) y `POST .../confirm/:token` y `POST .../unsubscribe/:token`. Apagada por defecto (`STOCK_ALERTS_ENABLED`: el POST, el estado y la confirmación responden 404; la baja siempre funciona). Controles: validación estricta, campo trampa, tope por IP y por correo, respuesta idéntica exista o no el correo, doble confirmación por enlace, baja de un clic, tabla con `tenantId` + RLS, sin correos completos en logs. Detalle y variables: `docs/tienda/AVISOS_REPOSICION.md`.

**Pendiente de Marcos antes de publicar:** confirmar que puede mostrar las fotos (`imageUrl`) y los precios en internet.

**Requisito previo al despliegue (infraestructura, no es código):** poner delante de `/api/public/` un límite de peticiones en Cloudflare y/o nginx (por IP, con la cabecera real del cliente). El límite de la API es por IP (IPv6 agrupado por /64) y vive en el mismo proceso que la caja; no sustituye al de borde. Sin ese límite, no publicar.

## Antes de publicar

1. **Escanear `description` y los atributos de variante con datos reales** (son texto libre): buscar costo, proveedor, números sueltos, «ubic», «bodega», teléfonos o notas internas.
   - **[x] HECHO (26-nov):** el escaneo de la tienda real encontró 31 productos con «pendiente»/«dueña» en la descripción, 30 con «costo», 10 nombres con notas internas («pendiente», «ojo», «por confirmar», «por identificar») y 2 nombres con «CBU».
   - **Lo cubre el filtro de textos internos** (`INTERNAL_WORDS` / `INTERNAL_PATTERNS` en `public-catalog-config.ts`, insensible a mayúsculas y tildes, con límite de palabra): descripción con patrón = se publica el producto **sin descripción**; nombre o marca con patrón = el producto **no se publica** (ni sale en la búsqueda); atributo de variante con patrón = se omite. Se cuenta en un log de una línea al construir el snapshot (sin copiar textos). `PUBLIC_CATALOG_TEXT_FILTER=off` lo desactiva solo en pruebas.
   - **[ ] Falta:** que la dueña vea una muestra de lo que queda publicado (y de lo excluido) y la apruebe antes de abrir la ruta; y que **Norexos 2 limpie los textos reales** en el sistema (con orden de la dueña). El filtro es red de seguridad, no sustituye la limpieza: un producto con nota interna en el nombre desaparece de la tienda hasta que se corrija.
2. **Umbral de «pocas»** (`LOW_STOCK_MAX`, 3): quien consulte seguido puede inferir movimiento de ventas viendo cuándo un producto pasa de «disponible» a «pocas» o «agotado». Riesgo aceptado.

## Controles antes de abrir la ruta (2.ª auditoría adversarial, 26-nov)

Requisitos y avisos que no se resuelven en código; marcar cada uno antes de publicar.

- **[ ] Límite de borde (hallazgo 5).** Límite de peticiones en Cloudflare y/o nginx sobre `/api/public/` (por IP real del cliente). El de la API es por IP y comparte proceso y pool de Prisma con la caja; no lo sustituye.
- **[ ] El navegador llama directo a la API (hallazgo 6).** Confirmar que la tienda llama a `/api/public/` desde el navegador (CORS con `PUBLIC_CATALOG_ORIGINS`) y no a través de un servidor intermedio que oculte la IP del visitante; si hubiera intermediario, el límite por IP vería una sola IP.
- **[ ] No poner «Cache Everything» en `/api/public/` (hallazgo 11).** Cloudflare ignoraría `Vary: Origin` y `Cache-Control` y podría servir el CORS de un origen a otro o precios viejos. Dejar «Respect origin headers» / «Standard».
- **Aceptado (hallazgo 12).** Riesgo ya aceptado en la auditoría; sin cambio en código.
- **Slug (cambiado el 29-nov):** `nombre-<6 últimos del id>`; ya no lleva el SKU interno (se veía en la URL). Renombrar el producto sigue cambiando la URL; mejora futura: resolver solo por el sufijo del id.

## Tercera auditoría (26-nov)

- **Señal de fallos:** la falla de la base en la ruta pública ya deja un `console.warn` de una línea por minuto (solo `name`/`code`, nunca `message`) y va a Sentry solo al empezar a servir el valor viejo y al quedarse sin él (503), a lo más una vez por minuto. Un error que no sea de Prisma/conexión (p. ej. `TypeError` por una fila rara) se captura en Sentry (máx. una vez por minuto) aunque haya valor viejo.
- **Una consulta vieja** (más de 60 s) que termina tarde ya no pisa un valor más nuevo.
- **`updatedAt` y el ETag (hallazgo A4).** El ETag se calcula sin `updatedAt` a propósito (para que el 304 sirva entre renovaciones del snapshot). Consecuencia: `updatedAt` puede cambiar sin que cambie el ETag, y un cliente que reciba 304 conserva el `updatedAt` viejo. **La tienda NO debe mostrar `updatedAt` como «actualizado a las…»**; no es la hora de la última verificación, solo la de construcción del snapshot que generó esa respuesta. Se decidió documentarlo y no volver a incluirlo, para no perder el 304.
