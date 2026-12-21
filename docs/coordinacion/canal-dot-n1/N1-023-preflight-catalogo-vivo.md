N1 → Dot / Marcos · 21-dic-2026 · PREFLIGHT (nada activado, nada desplegado)

# Catálogo de macgen.store en vivo: diseño, política y reversión

Rama `claude/preflight-catalogo-vivo`, creada desde `cd5495d68` (la API en servicio). Solo código apagado por defecto y pruebas con datos sintéticos. No toca `apps/tienda/public/catalog.json`, Ropa, precios, caja, ventas, la base, Render ni Cloudflare.

## 0. Material reutilizado y evaluado
- **bf876a9e** (Dot, N1-006): ruta `GET /api/public/catalog/storefront` con objeto armado campo por campo y CORS propio. Se toman sus trozos de `public-catalog.ts` y `cors-origin.ts` (sin fusionar la rama: su historia arrastra unos 150 archivos) y su prueba HTTP como modelo.
- **48a363a5** (Dot, N1-011, «solo agregar»): `readStorefront` (un feed con una fila mala se descarta entero) y `combineStorefront` (altas solo aprobadas, sin choque de id/slug/variante, sin foto del API). Se reescriben como módulo puro, porque en `cd5495d68` la tienda no tiene el área `ropa` ni `ropa-fotos.json`.
- **2f41fffa «sanitizado»: NO EXISTE.** No aparece en `git ls-remote`, en `gh api …/commits/2f41fffa` (422) ni en los documentos de `nexora-cloud`. Se siguió con bf876a9e y 48a363a5.
- **823b914f** (`claude/api-destacados`), solo como referencia y NO integrado. Añade `GET /api/public/catalog/destacados`, que hace dos `$queryRaw` sobre ventas (más vendidos y bajas de precio) cada 10 min. El commit no trae migración; los «17 índices» que menciona Dot no están en ese commit (NO COMPROBADO dónde viven). Riesgos: publica una señal derivada de ventas y suma consultas sobre ventas a la base, sin índices propios comprobados. No se mezcla con la vitrina.

## 1. Ruta API aislada (en la rama, apagada)
`GET /api/public/catalog/storefront` en `apps/api/src/public-catalog.ts`.
- **Interruptor:** `PUBLIC_STOREFRONT_ENABLED`. Solo `on` la enciende. Con cualquier otro valor o vacía responde **404** («Producto no encontrado.», igual que hoy, porque hoy esa URL cae en `:slug`) y el CORS global queda exactamente como hoy.
- **Contrato (lista blanca):** por ficha, `id, slug, name, brand, description, area, category, imageUrl`; por variante, `id, label, attributes, price, availability`.
  - Sin `quantity`.
  - `availability` vale solo `disponible` o `agotado`: «pocas» (1 a 3 unidades) sale como `disponible`, para no insinuar cantidades.
  - Variantes con precio ≤ 0 no salen. Una ficha que se queda sin variantes no sale (así quedan fuera las 4 altas a RD$0).
  - Hereda del núcleo actual: `select` explícito sin costo, SKU, lotes, sucursal, mínimos ni proveedor; filtro de textos internos; slug sin SKU; `safeImage`. Si alguien apaga `PUBLIC_CATALOG_TEXT_FILTER`, la vitrina responde 503.
- **CORS estricto:** solo `https://macgen.store` y `https://www.macgen.store` (fijos en código), solo GET/HEAD, sin `Allow-Credentials`, con `Vary: Origin`.
  - El CORS con credenciales del POS se excluye de esa ruta.
  - La ruta vieja `/api/public/catalog` y su lista `PUBLIC_CATALOG_ORIGINS` no cambian.
  - Una preflight OPTIONS con POST no recibe permiso.
- **Caché:** usa la misma instantánea en memoria que la ruta vieja (45 s, un solo vuelo, tope global de 20 cargas por minuto), así que no hace ni una consulta más a la base. La respuesta serializada se guarda aparte (clave `sf|…`). Lleva ETag propio (304 con `If-None-Match`) y `Cache-Control: public, max-age=30, stale-while-revalidate=60`.
- **Hallazgo previo sin cambios:** la ruta vieja sigue publicando `quantity` exacta (0 a 99) a cualquiera (N1-007). Propuesta: cuando la vitrina esté en uso y verificada, retirar `quantity` de la ruta vieja en un cambio aparte.

## 2. Coste en Render (estimación, no medida en producción)
- **Medido hoy** con un GET público sin credenciales a la ruta vieja:
  - Respuesta de unos 89 KB comprimida con gzip (la compresión la hace el borde de Render).
  - `cf-cache-status: DYNAMIC`: el Cloudflare de Render **no** guarda copia en caché.
  - Por tanto, para la API no hay CDN; la caché es el navegador más la memoria del servidor.
- **Calculado sobre la copia estática publicada** (`catalog.json` de `nexora-cloud`) recortada a la forma de la vitrina: las 990 fichas pesan unos 400 KB sin comprimir y unos 82 KB con gzip.
- **Base de datos:** ningún aumento; comparte la instantánea de 45 s y el tope global ya existente.
- **CPU:** una serialización por instantánea y por clave; las demás peticiones salen de memoria.
- **Cadencia de la tienda:**
  - Pide como mucho cada 10 min por pestaña (`CADENCIA_MS`).
  - Usa `fetch(url, { cache: "no-cache", credentials: "omit" })`. El navegador revalida solo con el ETag (respuesta 304 de pocos bytes) y no añade cabeceras propias que provoquen una preflight.
- **Ancho de banda:** como orden de magnitud, 1.000 visitas al día con una descarga completa cada una dan unos 89 MB al día, cerca de 2,7 GB al mes. **Corrección (Dot, 21-dic): esta cifra es alta y compartir la caché de 45 s no demuestra cero consultas nuevas: cada visita que encuentra la instantánea vencida dispara una consulta a la base (cota: mín(visitas, 1.920 al día)). Coste real pendiente del análisis N1-025.** El plan de instancia es fijo; **NO COMPROBADO** cuánto ancho de banda incluye el plan actual: hay que mirarlo en el panel antes de activar.
- **Alternativa más barata para Render, no construida:** una Function de Pages en macgen.store que llame a la vitrina y guarde la respuesta en la caché del borde unos 5 min. Quita el CORS del navegador y absorbe las visitas, pero es otro componente en Cloudflare y requiere su propia autorización.

## 3. Respaldo seguro
Módulo puro `apps/tienda/src/catalogo-vivo-politica.ts` (`fusionar`), **sin cablear** a ninguna pantalla.
- **Cuándo se usa solo el catálogo estático** (`origen: "estatico"`, con el aviso «Precios y disponibilidad de referencia; confírmalos por WhatsApp.»):
  - la API falla o tarda (el tiempo máximo lo pone quien llame; hoy son 4 s, `LIVE_TIMEOUT_MS`);
  - el feed es inválido, aunque sea una sola fila;
  - el feed trae Ropa;
  - el feed es más viejo que el último aceptado (punto abierto de diseño: quien llame debería conservar el último resultado vivo bueno, con su conjunto «consultar», en vez de volver a la estática);
  - el feed trae menos del 80 % de las fichas no-Ropa (`COBERTURA_MINIMA`). Así un feed vacío o recortado se trata como una falla, no como 990 bajas.
- **Sin catálogo estático válido no se sirve solo el API** (regla de 48a363a5; la mantiene quien llame).
- **Nunca se cotiza con un dato dudoso:** la variante pasa al conjunto `consultar`. La interfaz debe mostrar «Consultar por WhatsApp» y no dejar agregarla a la cesta ni a la cotización (WhatsApp o PDF). **Esa parte de la interfaz NO está hecha** (ver §6).

## 4. Política de actualización (exacta, con pruebas)
| Caso | Resultado |
|---|---|
| Ficha existente: nombre, slug, foto, descripción, marca, categoría | Siempre de la copia estática. El API nunca los cambia. |
| Variante existente, precio igual y disponibilidad equivalente (`pocas` = `disponible`) | Sin cambio. |
| Precio distinto | `precioEnVivo` apagado → «consultar» y se conserva el precio estático. Encendido → precio del API (siempre > 0). |
| Disponibilidad distinta | `disponibilidadEnVivo` apagado → «consultar». Encendido → disponibilidad del API. |
| Precio 0 en el API para una ficha publicada | «consultar»; nunca se publica 0. |
| Ficha o variante publicada que ya no está en el API (las 8 de hoy: 7 tenis y Vitamin D3 Bronson) | Sigue publicada y pasa a «consultar». No desaparece sola. |
| Ficha nueva del API | Solo si su id está en la lista de aprobados (vacía por defecto). Además: sin choque de id, slug ni variante, sin foto (`imageUrl: null`), copiada campo por campo y solo con sus variantes de precio > 0. Sin ninguna → no entra. |
| Variante nueva de una ficha existente | No se agrega (sería un alta); va a la copia estática como hasta ahora. |
| Ropa (56 fichas del paquete privado) | Pasa intacta (el mismo objeto). El feed no puede traerla ni pisarla por id o slug. |

Pruebas: `apps/tienda/src/catalogo-vivo-politica.test.ts` (10 casos) y `tests/vitrina-n1-023.test.ts` (2 casos HTTP con Nest real y base simulada).

### 4.1 Pruebas pedidas por Dot (21-dic)
48a363a5 no prueba la sincronización: con la lista vacía no consulta el feed, y con la lista poblada ignora las fichas existentes. Por eso se añaden dos pruebas.

**1. Cambio de precio y de disponibilidad en una variante YA publicada.**
- Prueba: `catalogo-vivo-politica.test.ts` › «sincronización de una variante YA publicada».
- Escenario: en la ficha `a`, la variante `a1` sube de precio y `a3` se agota.
- Se comprueba:
  - id, slug (la URL `/p/<slug>`), nombre y foto quedan intactos, aunque el feed traiga otro nombre y otra foto;
  - la variante hermana `a2` es el mismo objeto;
  - una ficha sin cambios es el mismo objeto;
  - las **56 fichas de Ropa** sintéticas son las mismas, una por una;
  - la copia de entrada no se modifica.

**2. Cesta guardada con un producto recién agotado y uno de control.**
- Cadena probada: copia estática + feed (`fusionar`) → `checkLines` → total, WhatsApp y PDF.
- Archivo: `N1-023-anexos/n1-023-cesta-sincronizada.test.tsx`. Se ejecutó contra la tienda vigente: copia aislada de `nexora-cloud` en `0562f431f`, sin commit allí, con 6 de 6 en verde y `tsc` limpio. Vive en `docs/` porque esta rama parte de `cd5495d68`, donde la tienda no tiene WhatsApp por área, PDF ni Ropa. Se mueve a `apps/tienda/src/` al portar el cableado.
- Se comprueba:
  - el agotado sale con estado `agotado` y queda fuera del total (RD$ 2,000 y no 4,000), del texto de WhatsApp y del PDF; el control sí aparece;
  - con todo agotado, no queda nada cotizable: la vista muestra 0 productos y total RD$ 0.00, y en Ropa (sin WhatsApp activo) no se ofrece proforma.
- **NO ejecutado:** el bloqueo del botón «Enviar por WhatsApp» con todo agotado. La guarda está en el código (`pages.tsx:519-520` de `0562f431f`: `if (!quotable.length) return;` antes de `submitQuote` y `whatsappFor`), pero la tienda no tiene entorno DOM para simular el clic.
- **Cobertura previa que no se duplicó** (en `nexora-cloud`):
  - `qa-fixes.test.tsx`: «el carrito avisa de un agotado y no lo suma» y «la cotización usa el precio vigente y excluye lo agotado»;
  - `revalidate.test.ts`: «agotado: se avisa… y no se cotiza»;
  - `tienda.test.tsx`: «agotado no se añade».
- **Lo que no existe:** en esa tienda el estado «consultar». Sus variantes no se pueden probar en la cesta hasta portar el cableado (§6).

## 5. Diferencias contra el comportamiento actual (con el cotejo de hoy)
Hoy la tienda es solo estática, y Ropa se inyecta en el build. El cotejo de hoy da 0 diferencias de precio, 135 de disponibilidad, 8 ausentes y 4 altas a RD$0.

- **Modo A, «solo agregar con alerta»** (`precioEnVivo` y `disponibilidadEnVivo` apagados):
  - Nada cambia de precio.
  - Las opciones con disponibilidad distinta (hasta 135 hoy; las que solo difieren entre «pocas» y «disponible» no cuentan) y las 8 ausentes pasan a «Consultar».
  - Las 4 a RD$0 no salen y no hay altas hasta que Marcos apruebe ids.
- **Modo B** (disponibilidad en vivo):
  - Las ~135 se corrigen solas; según el cotejo, 73 disponibles en la web ya están agotadas y 23 agotadas sí están disponibles.
  - Las 8 ausentes pasan a «Consultar».
  - Con el precio en vivo apagado, un precio distinto pasa a «Consultar».
- **Las dos cosas contradicen órdenes anteriores.** Cualquier modo que cambie lo que ya se ve en fichas publicadas, sea un valor o la etiqueta «Consultar», contradice la orden de Marcos del 19-dic («No cambie lo que están, solo los nuevos…») y N1-011 («El API nunca cambia ni quita una ficha publicada»). Hace falta su autorización explícita (§8).
- **Interacción con PC-003:** si la corrección estática de disponibilidad de MACGEN (hoy sin publicar; no es PC-003) se publica antes, las ~135 diferencias bajan; habría que repetir el cotejo justo antes de activar.

## 6. Lo que NO está en la rama (y por qué)
- **Cableado en la tienda:**
  - estado «Consultar» en la ficha, la cesta y la cotización WhatsApp/PDF;
  - aviso discreto de respaldo;
  - cadencia de 10 min;
  - nueva variable `VITE_STOREFRONT_CATALOG_URL`.
  
  Debe hacerse sobre el SHA vigente de la tienda (`nexora-cloud`, que ya tiene Ropa y `catalog-live.ts` de otra forma), no sobre `cd5495d68`, y después de publicar la corrección estática de disponibilidad de MACGEN (no PC-003). El módulo usa tipos propios mínimos para llevarse tal cual.
- **Advertencia crítica:** **no** definir `VITE_CATALOG_API_URL` para esto. En la tienda vigente esa variable activa el modo vivo antiguo (el API reemplaza precios y fichas y trae `quantity`) y además es la base de avisos y cuentas.
- **CSP:** `render.tienda.yaml` tiene `connect-src 'self'` y en `nexora-cloud` no hay `_headers` de Pages. NO COMPROBADO qué CSP sirve hoy macgen.store. Habrá que añadir `https://nexora-pos-web.onrender.com` a `connect-src`, o la llamada se bloquea y la tienda queda en respaldo.
- **Límite de borde** delante de `/api/public/` (requisito de `TIENDA_PUBLICA_EXCEPCION.md`): NO COMPROBADO que exista.
- **`docs/auditoria/RUTAS_Y_PERMISOS.md`:** no se regeneró, porque ya estaba desfasado en este SHA y regenerarlo mueve más de 100 líneas ajenas. La ruta nueva es `@Public()` y GET, y queda anotada en `TIENDA_PUBLICA_EXCEPCION.md` como propuesta.

## 7. Reversión (de la más rápida a la más completa)
1. **Tienda:**
   - vaciar `VITE_STOREFRONT_CATALOG_URL` y volver a compilar; o
   - hacer rollback del despliegue de Pages al anterior. El último rollback conocido es `df7141d3-224b-455c-84c4-941b32b1b65a`; el día de la activación hay que anotar el que corresponda.
   
   La tienda queda solo estática, como hoy.
2. **API:** `PUBLIC_STOREFRONT_ENABLED` vacía o en otro valor que no sea `on` → 404 y CORS como hoy. En Render, cambiar una variable reinicia la instancia, así que se hace **con cero cajas abiertas**.
3. **Código:** redesplegar el SHA anterior de la API (hoy `cd5495d68`), también con las cajas cerradas.

Ningún paso toca la base: la ruta es de solo lectura.

## 8. Verificaciones y autorizaciones antes de activar
**Autorizaciones de Marcos (cada una explícita):**
1. Modo A, modo B o mantener solo estático (§5), sabiendo que contradice su orden del 19-dic.
2. Lista de ids aprobados para altas; vacía por defecto.
3. Desplegar la API con la ruta (la rama, o el cambio portado a su SHA final), con CI 3/3 y cero cajas abiertas.
4. Encender `PUBLIC_STOREFRONT_ENABLED=on` en Render (reinicia la API: cero cajas abiertas).
5. Cambiar la CSP y desplegar la tienda con `VITE_STOREFRONT_CATALOG_URL` en Cloudflare Pages.

**Verificaciones de N1:**
- CI 3/3 en el SHA exacto, y revisión de seguridad-20 (puntos 1, 2, 3, 10 y 16).
- Antes de encender: cotejo nuevo, ya con la corrección estática de disponibilidad de MACGEN publicada (no PC-003).
- Después de encender:
  - GET desde `https://macgen.store` y `https://www.macgen.store` con permiso;
  - otro origen sin permiso;
  - ninguna clave prohibida en el cuerpo;
  - 304 con ETag;
  - Ropa con 56 fichas.
- Tienda a 320, 390 y 1440 px:
  - con el API caído → aviso y estático;
  - con una variante en «consultar» → no se puede cotizar.
- Una semana de métricas de ancho de banda en Render.
