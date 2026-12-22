N1 → Dot / Marcos · 22-dic-2026 · RAMA DE PRUEBAS (nada encendido, nada desplegado)

# N1-035 · Conector de existencias en vivo de MACGEN

Rama `claude/conector-stock-vivo`, creada desde `origin/nexora-cloud` (`acf592e94`). Autorización de Marcos: «Procede», solo para construir en rama de pruebas con datos ficticios.

No se tocó: el POS (`apps/web`), los flujos de caja, la base productiva, Render, Cloudflare (no hay Worker, DO ni KV creados), las credenciales ni ninguna migración. Todo queda **apagado por defecto**.

## 1. Diseño

```
Venta / ajuste / recepción ──(disparador stock_event, al COMMIT)──▶ RealtimeEvent stock.changed
                                                                         │ (aviso: qué variante mirar)
Lector único en la API (bucle propio, 1–2 s) ◀───────────────────────────┘
   │ estado vigente desde la base (mismo criterio que GET /api/public/catalog)
   │ solo si el estado cambió · HMAC · seq · lotes · reintentos
   ▼
Receptor en Cloudflare (Worker + Durable Object con SQLite) ──WebSocket (hibernación)──▶ pestañas de macgen.store
```

### 1.1 Lector (`apps/api/src/stock-vivo/`)
- **`worker.ts`** (`StockVivoWorker`, registrado en `app.ts`). Con `STOCK_VIVO_ENABLED` distinto de `on` termina en la primera línea: no importa el lector, no abre conexión y no crea temporizadores. No registra rutas: ni el POS ni la ruta pública cambian.
  - Encendido con URL que no sea https o con un secreto de menos de 32 caracteres, tampoco arranca y lo deja escrito en el registro.
- **No depende del POS.** No usa `RealtimeHub` ni necesita pantallas abiertas. Tiene un `PrismaClient` propio con `connection_limit=1`, o sea, **una conexión más a la base**.
- **Un solo lector.** Cada vuelta empieza con `pg_try_advisory_lock(735035035)`, un candado de sesión que **no** es el `734918203` del disparador. Primero mira en `pg_locks` si la sesión ya lo tiene. Si Prisma reconectó, lo vuelve a pedir, y entonces puede ganarlo otro lector.
  - Sin candado, no lee y lo reintenta a los 30 s.
- **Lectura.** `RealtimeEvent` con `branchId = rama web`, `type='stock.changed'` e `id > cursor`, en orden y en lotes de 500, cada `STOCK_VIVO_INTERVALO_MS` (1.000–2.000 ms; 1.500 por defecto).
  - El orden por `id` es seguro porque el disparador toma `pg_advisory_xact_lock(734918203)` al COMMIT, y eso hace que los ids salgan en orden de confirmación.
- **Sucursal verificada.**
  - La consulta solo lee eventos de la rama web.
  - El evento se acepta solo si también `Variant.branchId` y `Product.branchId` coinciden con la rama web.
  - Si no coinciden, se descarta y el registro anota «N variante(s) descartadas: sucursal distinta de la web». Así se cubre también un evento forjado con la rama web y una variante ajena.
- **Desviación justificada del diseño.** El lector usa el evento **solo como aviso** y **no** toma su `qtyOnHand`. En la misma consulta que ya hacía falta para verificar sucursal, publicación y precio, trae `stock` y lotes, y calcula lo vendible con `sellableQty`, `expiredQty` y `availabilityOf`, las mismas funciones de la ruta pública. Hay dos motivos:
  - repetir un evento viejo, por ejemplo tras un reinicio, no puede devolver un vencido a «disponible»;
  - no depende de que el SQL del disparador y el `expired()` de JS coincidan.

  El costo es igual: una consulta por lote.
- **Cursor sin migración.** El cursor lo guarda el receptor, que lo devuelve en `hola`.
  - Si el cursor es menor que `min(id) − 1`, mayor que `max(id)` o la tabla está vacía, el lector lo da por caducado: salta a `max(id)` y hace una conciliación completa. Esto pasa si la retención de 48 h borró eventos o si la base es otra.
  - La deduplicación se siembra con los estados que guarda el receptor. Por eso, al reiniciar, no se repite nada.

### 1.2 Proyección sin cantidades
- **Qué se proyecta.** Las variantes de lo publicado, con el mismo `where` y la misma `PUBLIC_PRODUCT_SELECT` y `toPublicItem` que la ruta pública: activo, sin kit, sin servicio, en la rama web, área publicada y filtro de texto interno.
  - Una prueba compara el conjunto con el que devuelve `PublicCatalogController` sobre la misma base.
  - `public-catalog.ts` no se editó.
- **Estado** = `availabilityOf(vendible)`. Pasa a «consultar» en estos casos:
  - la variante está inactiva o se despublicó (en la conciliación completa, lo que se había enviado y ya no aparece);
  - el precio es ≤ 0;
  - el precio o lo vendible no son finitos;
  - falla el cálculo.
- **Envío.** Solo lo que cambió, comparado con lo último que el receptor confirmó. La carga lleva **solo** `{id, estado}`, y el receptor rechaza con 400 cualquier otra clave.
  - El `id` es el de la variante de Nexora, que ya es público en la ruta `/api/public/catalog`.

### 1.3 Envío firmado
- `POST {STOCK_VIVO_URL}/ingest`. Cabeceras:
  - `x-sv-ts`: milisegundos desde 1970;
  - `x-sv-firma`: `hex(HMAC-SHA256(STOCK_VIVO_SECRET, ts + "\nPOST /ingest\n" + cuerpo))`;
  - `x-sv-instancia`: id aleatorio del lector, solo para el registro.
- El `seq` va dentro del cuerpo y entra en la firma.
- Los cambios van en lotes de 200 como máximo.
- **Reintentos:** 4 intentos con espera de 0,5, 1 y 2 s, y tiempo máximo de 10 s por intento. Entre reintentos el seq no cambia.
  - Si la vuelta falla, el lector espera con retroceso exponencial, hasta 60 s.
  - El cursor y la deduplicación solo avanzan cuando el receptor confirma.
- Solo `https`; `http` únicamente para localhost en las pruebas. Las redirecciones se rechazan.
- **Señal de vida:** un `latido` si pasaron 60 s sin ningún envío.
- **Convive con las cajas.** Cada vuelta va en `try/catch`, sin solapes y con temporizadores `unref`. `detener()` aborta el envío en curso y corta los reintentos, así el apagado de la API no espera. En el registro, los errores ajenos salen solo con `name` y `code`, porque el mensaje de Prisma copia datos de la consulta, y nunca con cantidades.

### 1.4 Conciliación
Es completa. Se hace:
- al arrancar;
- a las **00:05 de Santo Domingo** (04:05 UTC; RD no cambia de hora);
- cada `STOCK_VIVO_CONCILIAR_HORAS` (6 por defecto, de 1 a 24);
- cuando el cursor caducó.

Calcula el estado de todo lo publicado y manda solo lo que difiere. Cubre lo que el disparador no avisa: los lotes que vencen con el paso del día, la despublicación, una variante desactivada y el precio a 0.

### 1.5 Receptor (`apps/stock-vivo-edge/`): SOLO CÓDIGO, NO DESPLEGADO
- **`src/receptor.ts`.** Lógica pura con almacenamiento, sockets y reloj inyectados, y **probada**. Todo el estado vive en el almacenamiento, así sobrevive a la hibernación.
  - Verifica la ventana de tiempo de ±60 s y el HMAC, con `crypto.subtle.verify`, que compara en tiempo constante.
  - Ignora un `seq` menor o igual al último (409). La excepción es el **mismo seq con el mismo cuerpo** (hash SHA-256): se trata como un reintento ya aplicado y responde 200 `repetido`.
  - Guarda el estado por variante (`e:<id>`), `seq`, `hash`, `cursor`, `vida` y `fuente`.
- **`src/worker.ts`.** Cascarón con un Worker que enruta `/ingest` y `/ws` a un único DO (`idFromName("macgen")`), más el DO `StockVivoDO`.
  - Usa `acceptWebSocket` (Hibernation API), `webSocketMessage`, que ignora lo que llegue, y `alarm`.
  - Usa tipos mínimos propios y no añade `@cloudflare/workers-types`.
  - **NO PROBADO en workerd.** Sí pasa `tsc --strict`.
- **`wrangler.toml.example`** no lleva IDs reales. Usa `new_sqlite_classes` y trae `STOCK_VIVO_EDGE="off"` por defecto.
- No tiene `package.json`, a propósito: `apps/*` es un workspace de pnpm, y un paquete nuevo rompería `--frozen-lockfile` y las imágenes de Render.

## 2. Protocolo (para alinear la tienda)

### 2.1 Lector → receptor (`POST /ingest`, firmado)
| Mensaje | Cuerpo | Respuesta 200 |
|---|---|---|
| Saludo | `{"v":1,"tipo":"hola"}` | `{"seq":12,"cursor":"98765"\|null,"estados":{"<variante>":"pocas",…},"extra":["<variante Nexora de Ropa>",…]}` |
| Cambios | `{"v":1,"tipo":"cambios","seq":13,"cursor":"98790","cambios":[{"id":"<variante>","estado":"agotado"}]}` | `{"ok":true,"seq":13}` |
| Señal de vida | `{"v":1,"tipo":"latido","seq":14,"cursor":"98790"}` | `{"ok":true,"seq":14}` |
| Interruptor | `{"v":1,"tipo":"interruptor","seq":15,"encendido":false}` | `{"ok":true,"seq":15}` |

- `estado` ∈ `disponible | pocas | agotado | consultar`.
- `cursor` es una cadena de dígitos (BigInt).
- Máximo 500 cambios por mensaje.
- **Errores:**
  - 401 `{"error":"fuera de ventana"|"firma"}`;
  - 400 cuando el JSON, la versión, el tipo, el seq, el cursor o un cambio no son válidos (también si un cambio trae una clave distinta de `id` y `estado`);
  - 409 `{"seq":<último>}` cuando el seq es viejo. El lector vuelve a saludar y vuelve a sembrar sus estados.
- Mismo seq con el mismo cuerpo: `{"ok":true,"seq":N,"repetido":true}`.
- El cuerpo admite 256 KB como máximo (413).

### 2.2 Pestaña ↔ receptor (`GET /ws`, WebSocket)
- Al aceptar la conexión, revisa `Origin`, que debe estar en `ORIGENES`; si no, responde 403.
- **Apagado** (variable o interruptor guardado): responde HTTP 503 `{"t":"estatico"}`.
- **Mensajes del servidor** (la pestaña no envía nada; lo que mande se ignora):

| Mensaje | Cuándo | JSON |
|---|---|---|
| Todo | al conectar y cuando la fuente vuelve | `{"t":"todo","seq":13,"fuente":"viva"\|"sin-fuente","estados":{"<id>":"pocas",…}}` |
| Cambios | cada envío con cambios | `{"t":"cambios","seq":13,"estados":{"<id>":"agotado"}}` |
| Sin fuente | más de 2 min sin señal de vida | `{"t":"sin-fuente"}` |
| Estático | interruptor apagado; luego cierre con código 4000 | `{"t":"estatico"}` |

- **`<id>`.** En Suplementos, Maquillaje y Fajas/Tenis es el id de la variante, el mismo de `catalog.json`. En Ropa es el id de la ficha o variante de la correspondencia privada. **El id Nexora de Ropa nunca sale a la pestaña.**
- **Reglas de la tienda (lado Dot):**
  - con `sin-fuente`, o con `todo` que traiga `fuente:"sin-fuente"`, todo lo no confirmado pasa a «Consultar»;
  - con `estatico`, un cierre o un error, la tienda queda estática;
  - **reconexión:** tras el cierre 4000 (`estatico`), no se reconecta en esa visita. Tras un error o un cierre de otro tipo, se reconecta con retroceso largo y tope, por ejemplo 5 s, 30 s, 2 min y luego cada 10 min. El navegador no puede leer el cuerpo del 503 y solo ve un error; sin retroceso, las pestañas gastarían el cupo con el borde apagado;
  - lo que no aparece en `estados` sigue estático;
  - un `seq` menor o igual al último visto se ignora.

## 3. Correspondencia privada de las 56 de Ropa
- En la API, `AREA_BY_CATEGORY` no tiene Ropa. Con el criterio de la ruta pública, el lector **nunca** proyecta Ropa. No se amplió la publicación.
- **Cómo entra, solo si Marcos lo decide:**
  1. El secreto del Worker `ROPA_MAPA` lleva el JSON `{"<variante Nexora>":"<id de Ropa en la web>"}`. Se carga con `wrangler secret put` y **nunca va en el repo**. Admite 500 pares como máximo; si el JSON no es válido, Ropa queda estática.
  2. El receptor devuelve en `hola` la lista `extra` con las variantes Nexora del mapa.
  3. El lector solo la atiende con `STOCK_VIVO_ROPA=on`, que está apagado por defecto. Para esas variantes calcula el estado con estas condiciones: variante y producto activos, sin kit ni servicio, en la rama web y con precio mayor que 0.
- **Ropa sin pareja** no entra al flujo y se queda estática. Una Ropa con pareja pero sin dato tampoco se emite, así que nunca pasa a «disponible» sin dato.
- **Pendiente de decisión:**
  - que el receptor elija qué variantes extra mira el lector, porque quien tenga el secreto podría pedir el estado grueso de cualquier variante de la rama web;
  - confirmar que las 56 tienen pareja en Nexora. **NO COMPROBADO.**
- En las pruebas solo hay correspondencia ficticia.

## 4. No duplicación
- En el lector: deduplicación por variante contra lo que el receptor confirmó, sembrada en cada `hola`.
- En el receptor: seq estrictamente creciente, más el reintento idempotente (mismo seq y mismo hash).
- Un solo lector, por el candado de sesión. Si dos lectores llegaran a enviar a la vez, el seq rechaza al segundo con 409, y ese lector vuelve a saludar.

## 5. Capacidad (estimación; NADA MEDIDO en producción)
- **Base de datos.** Una conexión extra, y por vuelta dos consultas mínimas: el candado y un rango por índice `(branchId, id)`.
  - Con 1,5 s son unas **1,3 consultas por segundo** (unas 115.000 al día).
  - Con eventos, se suma una consulta de productos por lote, más otra de variantes si Ropa está encendida.
  - La conciliación es una consulta como la de la ruta pública, unas 5 al día con los valores por defecto.
- **Avisos al Worker/DO.**
  - Señales de vida: hasta 1.440 al día.
  - Cambios: como máximo un POST por vuelta con cambios. Depende de las ventas (**NO MEDIDO**). Con 300 a 600 lotes con cambios al día, quedan unos 2.000 a 2.500 POST al día.
  - Conexiones de pestañas: una petición por visita.
  - Alarmas: solo cuando hay silencio.
- **Cupo gratis de Cloudflare.**
  - Durable Objects: 100.000 peticiones al día y 13.000 GB-s al día. Los mensajes WebSocket entrantes cuentan 20:1, y las pestañas no envían ninguno. Si los mensajes **salientes** cuentan: **NO COMPROBADO**.
  - **Duración, riesgo.** El latido de 60 s despierta el DO cada minuto.
    - Si hiberna unos 10 s después de cada evento: unos 1.440 × 10 s × 0,128 GB ≈ 1.800 GB-s al día.
    - Si no llegara a hibernar nunca: 86.400 s × 0,128 GB ≈ **11.000 GB-s al día, cerca del tope de 13.000**.
    - Hay que medirlo en la vista privada antes de encender.
  - Las peticiones al Worker también cuentan contra su cupo gratis de 100.000 al día.
- **Salida de Render:** cuerpos de 100 B a 20 KB, unos pocos MB al día.

## 6. Costo: **NO PROBADO**
Las cifras de arriba son cuentas en papel. No se creó nada en Cloudflare ni se midió el uso de ningún Durable Object, ni del CPU o la memoria de la API con el lector encendido.

## 7. Apagado (3 niveles)
1. **API:** `STOCK_VIVO_ENABLED` vacío o distinto de `on`. El lector no arranca: no hay conexión ni bucle. A los 2 minutos el receptor avisa «sin fuente» y las pestañas pasan a «Consultar» o a estático. Cambiar la variable en Render reinicia la API: **hacerlo con las cajas cerradas**.
2. **Borde:**
   - la variable `STOCK_VIVO_EDGE` en un valor distinto de `on`. Responde 503 `estatico` a las pestañas nuevas y cierra las abiertas con el siguiente envío o alarma. Cambiarla redespliega el Worker.
   - Interruptor guardado: el mensaje firmado `interruptor` con `encendido:false`. Es inmediato: cierra las pestañas con `estatico` y responde 503 a las nuevas.
     - **Ningún código de esta rama lo emite todavía.** Necesita el secreto y el `seq` vigente, que se obtiene con `hola`. Hoy, los apagados reales son la variable y el nivel 1.
3. **Tienda:** quitar la URL del WebSocket o la bandera del lado de Dot, y volver a compilar. Queda estática, como hoy.

## 8. Pasos de aprobación (cada uno con «sí» explícito de Marcos)
1. **Revisión.** Revisión independiente y CI 3/3 en el SHA exacto que se vaya a publicar.
2. **Publicar la API.** Fusionar a `nexora-cloud` y desplegar en Render **con las cajas cerradas** y con el «listo» de Marcos. La bandera sigue apagada.
3. **Cloudflare.** Crear el Worker y el DO desde `wrangler.toml.example`, y los secretos `STOCK_VIVO_SECRET` (el mismo de la API) y, si se aprueba, `ROPA_MAPA`.
4. **Vista privada para medir.**
   - En la API: `STOCK_VIVO_URL` y `STOCK_VIVO_SECRET`, y luego `STOCK_VIVO_ENABLED=on` (reinicia: cajas cerradas).
   - En el borde: `ORIGENES` solo con una vista privada.
   - Medir 24 a 48 h: peticiones y GB-s del DO, CPU de la API, conexiones a la base, eventos por día.
5. **Encender para el público:** poner `ORIGENES` de macgen.store y activar el lado de la tienda (Dot). Ropa solo con decisión aparte (`STOCK_VIVO_ROPA=on`).

## 9. Pruebas
**Ejecución local:**
- PostgreSQL 16.15 propio en `/tmp/n1-035-pg`, como usuario `postgres`, con las migraciones reales;
- sin heredar `DATABASE_URL` ni `NEXORA_TEST_PG_URL` (fijado solo a esa base local);
- en el CI corre con PostgreSQL embebido.

**`tests/stock-vivo-unidad.test.ts` (11):**
- apagado = sin crear lector ni temporizadores;
- encendido con configuración inválida no arranca;
- sin controladores en el módulo;
- configuración;
- solo https;
- corte del estado (precio 0, no publicada, NaN);
- deduplicación;
- 00:05 RD;
- URL de una sola conexión;
- `detener()` corta un envío colgado en menos de 1 s y no reintenta;
- el registro no copia el mensaje de un error de Prisma.

**`tests/stock-vivo-edge.test.ts` (12):**
- la firma de `node:crypto` la acepta WebCrypto;
- rechazo de un HMAC malo;
- rechazo de una marca de tiempo fuera de ventana;
- rechazo de un seq viejo; el mismo seq y el mismo cuerpo dan «repetido»;
- rechazo de la carga con cantidad;
- `hola`;
- `todo` al conectar y luego `cambios`;
- Ropa con id de ficha, sin pareja estática y mapa inválido;
- origen no permitido;
- «sin fuente» a los 2 min y vuelta con `todo`;
- interruptor guardado;
- interruptor por variable, que también cierra las pestañas que queden.

**`tests/stock-vivo-postgres.test.ts` (11, base real y receptor por HTTP local):**
- bandera apagada sin conexiones nuevas a la base;
- arranque con conciliación completa: carga de solo `{id, estado}`, sin `qty|quantity|stock|cost|sku|price` en ningún cuerpo, y **mismo conjunto que la ruta pública**;
- ajuste ficticio → `stock.changed` real → envío `agotado` con el cursor correcto;
- un cambio sin cambio de estado no produce envío;
- un evento de otra sucursal y un evento forjado no se envían, y quedan en el registro;
- con dos lectores, solo uno envía;
- reinicio: lee desde el cursor del receptor sin duplicar;
- vencimiento por la fecha solo en la conciliación de las 00:05 RD;
- conciliación cada N horas: precio 0 y desactivada → «consultar»;
- cursor caducado (eventos borrados) → conciliación completa sin duplicar;
- Ropa ficticia: solo la variante con pareja, y la pestaña ve el id de la ficha.

**Rojo/verde por mutación.** 19 mutaciones aplicadas una por una con un script. Todas dejaron al menos una prueba en **rojo**, y el código quedó restaurado (`git diff` limpio):
- HMAC;
- seq viejo;
- ventana de tiempo;
- solo `{id,estado}`;
- sucursal;
- deduplicación;
- candado;
- bandera;
- «sin fuente»;
- mapa de Ropa;
- cursor caducado;
- precio 0;
- Ropa apagada;
- conciliación de las 00:05 RD;
- conciliación periódica;
- cantidad en la carga;
- cierre por variable;
- abortar al detener;
- registro sin mensaje ajeno.

La de las 00:05 RD y la periódica sobrevivían en la primera versión de las pruebas; se separaron los casos hasta que ambas quedaron en rojo.

**Suites existentes en verde:**
- `public-catalog` (69);
- `realtime` (6);
- `retencion-seguridad-postgres` (3);
- `rutas-permiso`;
- `configuracion-pruebas`;
- `fusion-banderas-apagadas` (9);
- `sql-sin-unsafe`;
- `cloud-deploy`.

**«Ninguna ruta cambia con la bandera apagada»** se apoya en tres cosas, sin prueba HTTP nueva:
- una prueba estática: no hay `@Controller`, `@Get` ni `@Post` en `stock-vivo`;
- el arranque apagado no crea nada;
- `fusion-banderas-apagadas` y `public-catalog` pasan sin cambios. Esas suites arrancan Nest con `app.ts`, que ya registra `StockVivoWorker`.

**Otras comprobaciones:** `tsc --noEmit` de la API, `eslint` de los archivos nuevos, y `tsc --strict` del cascarón del borde.

**CI** (último commit con código, `27e9f86277a6aeaf3fb56f17ed4caffad07a82be`): run `51046284197`, con `verify`, `windows-installer` y `render-images` en verde. En `verify` corrieron los tres archivos `stock-vivo-*`, con PostgreSQL embebido (11, 12 y 11 pruebas), dentro de 207 archivos en verde.

## 10. NO PROBADO / límites
- El Worker y el DO en workerd o en Cloudflare real: hibernación, alarmas, `getWebSockets` y el código 101.
- El costo, el CPU y la duración del DO (§5 y §6).
- El lector contra la base de Render. Tampoco se probó el comportamiento si el pool de Prisma recicla la conexión: en ese caso se pierde el candado y se reintenta. Entre la pérdida y la siguiente vuelta, el seq evita el doble envío, pero la carrera **no** se probó.
- **El candado de sesión exige conexión directa a PostgreSQL.** No sirve detrás de un pooler en modo transacción (PgBouncer). NO COMPROBADO qué usa la base de Render.
- **Conexión muerta.** El latido no llega a las pestañas, así que una pestaña sin mensajes no distingue «sin cambios» de «conexión muerta». Falta un ping o un mensaje periódico del borde (lado Dot y borde). NO PROBADO.
- El lado de la tienda: Dot probó su parte por separado en `42383957`, que no está en el remoto.
- La lista real de las 56 de Ropa y sus parejas.
- Una variante publicada que esté más allá del tope `PUBLIC_CATALOG_MAX_PRODUCTS` (5.000): el aviso la proyecta, pero la ruta pública no la muestra. Es irrelevante con unas 1.000 fichas.
- El ETag de la ruta pública sigue como posible reconciliación de la tienda, no como sustituto de los avisos.
