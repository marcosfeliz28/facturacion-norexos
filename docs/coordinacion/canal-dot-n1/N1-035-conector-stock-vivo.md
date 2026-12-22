N1 → Dot / Marcos · 22-dic-2026 · RAMA DE PRUEBAS (nada encendido, nada desplegado)

# N1-035 · Conector de existencias en vivo de MACGEN (contrato v2, ajuste N1-036)

> **Cambio de protocolo: `v:2`, no compatible con v1.** Afecta a la pestaña (§2.2): `todo` trae vigencia y la Ropa va en un campo aparte; hay mensajes nuevos `vigencia` y `cambios` con `previa`. Dot debe ajustar su contrato de `8047d26` a §2.2 antes de la prueba conjunta.

Rama `claude/conector-stock-vivo`, creada desde `origin/nexora-cloud` (`acf592e94`). Autorización de Marcos: «Procede», solo para construir en rama de pruebas con datos ficticios.

No se tocó: el POS (`apps/web`), los flujos de caja, la base productiva, Render, Cloudflare (no hay Worker, DO ni KV creados), las credenciales ni ninguna migración. Todo queda **apagado por defecto**.

## 1. Diseño

```
Venta / ajuste / recepción ──(disparador stock_event, al COMMIT)──▶ RealtimeEvent stock.changed
                                                                         │ (aviso: qué variante mirar)
Lector único en la API (bucle propio, 1–2 s) ◀───────────────────────────┘
   │ estado vigente desde la base (mismo criterio que GET /api/public/catalog)
   │ solo si el estado cambió · HMAC · seq exacto · lotes con `fin` · acuse con huella
   ▼
Receptor en Cloudflare (Worker + Durable Object con SQLite, lote+estado en una transacción)
   ──WebSocket (hibernación): todo / cambios / vigencia / sin-fuente / estatico──▶ pestañas de macgen.store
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
  - La deduplicación (catálogo y Ropa por separado) se siembra con los estados que guarda el receptor. Por eso, al reiniciar, no se repite nada.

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


### 1.3 Envío firmado y acuse
- `POST {STOCK_VIVO_URL}/ingest`. Cabeceras:
  - `x-sv-ts`: milisegundos desde 1970;
  - `x-sv-firma`: `hex(HMAC-SHA256(STOCK_VIVO_SECRET, ts + "\nPOST /ingest\n" + cuerpo))`;
  - `x-sv-instancia`: id aleatorio del lector, solo para el registro.
- El `seq` va dentro del cuerpo y entra en la firma. La firma no cambió en v2.
- Los cambios van en partes de 200 como máximo (catálogo y Ropa juntos cuentan para el tope).
- **Reintentos:** 4 intentos con espera de 0,5, 1 y 2 s, y tiempo máximo de 10 s por intento. Entre reintentos el cuerpo y el seq no cambian.
  - Si la vuelta falla, el lector espera con retroceso exponencial, hasta 60 s.
- **Regla del acuse (nueva en v2).** Un envío con seq (`cambios`, `latido`, `interruptor`) solo se da por aplicado con el acuse del lote ESPERADO: HTTP 200 con `ok:true`, `seq` igual al enviado, `lote` igual al SHA-256 hex del cuerpo enviado y `aplicados` igual al número de cambios enviados (catálogo + Ropa; 0 en latido e interruptor).
  - Solo entonces el lector avanza su `seq`, su `revision`, la deduplicación y, en la última parte, el cursor.
  - Un acuse ausente, de otra seq, de otro lote o parcial **no avanza nada**: el lector vuelve a saludar (`hola`), siembra desde el receptor y concilia completo. Si el receptor no había aplicado, se reenvía una vez; si sí había aplicado, no se repite nada (probado con PostgreSQL real, §9).
  - Un 409 o cualquier otro 4xx también obliga a saludar de nuevo (p. ej., si el mapa de Ropa del borde cambió, el lector deja de mandar esa Ropa en vez de repetir el mismo lote sin fin).
- Solo `https`; `http` únicamente para localhost en las pruebas. Las redirecciones se rechazan.
- **Latido:** si pasaron 60 s sin una verificación confirmada (lote con `fin` o latido) **y no quedan eventos pendientes** (la vuelta leyó menos de 500). Con atraso no hay latido: la fuente no se declara viva hasta ponerse al día. Tras un arranque o un `hola` sin diferencias que mandar, el primer latido sale en la misma vuelta.
- **Convive con las cajas.** Cada vuelta va en `try/catch`, sin solapes y con temporizadores `unref`. `detener()` aborta el envío en curso y corta los reintentos, así el apagado de la API no espera. En el registro, los errores ajenos salen solo con `name` y `code`, porque el mensaje de Prisma copia datos de la consulta, y nunca con cantidades.

### 1.4 Conciliación
Es completa. Se hace:
- al arrancar;
- a las **00:05 de Santo Domingo** (04:05 UTC; RD no cambia de hora);
- cada `STOCK_VIVO_CONCILIAR_HORAS` (6 por defecto, de 1 a 24);
- cuando el cursor caducó;
- tras un acuse inesperado o un 409 (se vuelve a saludar).

Calcula el estado de todo lo publicado (y de la Ropa del mapa, si está encendida) y manda solo lo que difiere. Cubre lo que el disparador no avisa: los lotes que vencen con el paso del día, la despublicación, una variante desactivada y el precio a 0. **Una conciliación a medias no marca viva la fuente:** solo su última parte lleva `fin:true` (§2.1).

### 1.5 Receptor (`apps/stock-vivo-edge/`): SOLO CÓDIGO, NO DESPLEGADO
- **`src/receptor.ts`.** Lógica pura con almacenamiento, sockets y reloj inyectados, y **probada**. Todo el estado vive en el almacenamiento, así sobrevive a la hibernación.
  - Verifica la ventana de tiempo de ±60 s y el HMAC, con `crypto.subtle.verify`.
  - **Seq exacto:** solo acepta `seq = último + 1`. Un seq menor o con hueco → 409. La excepción es el **mismo seq con el mismo cuerpo** (SHA-256): reintento ya aplicado, devuelve el mismo acuse con `repetido:true`.
  - **Lote y estado juntos:** los estados del lote, `seq`, `hash`, `n` (aplicados), `cursor`, `revision` y, si verifica, `verificado`/`fuente` se escriben en **una sola transacción** del DO (`storage.transaction`), en `put` de 128 claves como máximo (tope del DO). Si algo falla, no queda nada escrito, responde 503 y no difunde; el reintento del mismo cuerpo se aplica entero.
  - Claves: `e:<id>` catálogo, `r:<id Nexora>` Ropa, `seq`, `hash`, `n`, `cursor`, `revision`, `verificado`, `fuente`, `apagado`.
- **`src/worker.ts`.** Worker que enruta `/ingest` y `/ws` a un único DO (`idFromName("macgen")`), más el DO `StockVivoDO`, con `acceptWebSocket` (Hibernation API), `webSocketMessage` (ignora lo que llegue), `alarm` y `storage.transaction`. Tipos mínimos propios; sin `@cloudflare/workers-types`. Probado en **workerd local** (§9.4), no en Cloudflare.
- **`wrangler.toml.example`** sin IDs reales: `new_sqlite_classes`, `STOCK_VIVO_EDGE="off"` y `ROPA_FICHAS=""` por defecto.
- No tiene `package.json`, a propósito: `apps/*` es un workspace de pnpm, y un paquete nuevo rompería `--frozen-lockfile` y las imágenes de Render.

## 2. Protocolo v2

### 2.1 Lector → receptor (`POST /ingest`, firmado)
| Mensaje | Cuerpo | Respuesta 200 |
|---|---|---|
| Saludo | `{"v":2,"tipo":"hola"}` | `{"seq":12,"revision":11,"cursor":"98765"\|null,"estados":{"<variante>":"pocas",…},"ropaEstados":{"<variante Nexora de Ropa>":"agotado",…},"ropa":["<variante Nexora de Ropa>",…]}` |
| Cambios | `{"v":2,"tipo":"cambios","seq":13,"cursor":"98790","fin":true,"cambios":[{"id":"<variante>","estado":"agotado"}],"ropa":[{"id":"<variante Nexora de Ropa>","estado":"pocas"}]}` | `{"ok":true,"seq":13,"lote":"<sha256 hex del cuerpo>","aplicados":2}` |
| Latido | `{"v":2,"tipo":"latido","seq":14,"cursor":"98790","revision":13}` | `{"ok":true,"seq":14,"lote":"<sha256>","aplicados":0}` |
| Interruptor | `{"v":2,"tipo":"interruptor","seq":15,"encendido":false}` | `{"ok":true,"seq":15,"lote":"<sha256>","aplicados":0}` |

- `estado` ∈ `disponible | pocas | agotado | consultar`. Cada cambio lleva **solo** `id` y `estado`.
- `cursor` es una cadena de dígitos (BigInt). `cambios` + `ropa` ≤ 500 por mensaje.
- **`fin`** (obligatorio en `cambios`): `true` solo en la última parte de un envío y solo si el lector está al día (en la lectura de eventos, si no quedan más de 500 pendientes). Las partes con `fin:false` aplican su estado y su seq, pero **no** verifican la fuente.
- **`revision`** = seq del último `cambios` aplicado. El latido solo vale si trae la misma `revision` que guarda el receptor.
- **Procedencia:** un id del mapa de Ropa en `cambios`, o un id fuera del mapa en `ropa`, rechaza el mensaje entero (400).
- **Errores:**
  - 401 `{"error":"fuera de ventana"|"firma"}`;
  - 400 cuando el JSON, la versión (`v` ≠ 2), el tipo, el seq, el cursor, `fin`, un cambio o la procedencia no son válidos;
  - 409 `{"seq":<último>,"revision":<revisión>}` cuando el seq no es `último + 1` o el latido trae otra revisión. El lector vuelve a saludar;
  - 503 `{"error":"almacen"}` si la transacción falló (no se aplicó nada; reintentar el mismo cuerpo);
  - 413 si el cuerpo pasa de 256 KB.
- Mismo seq con el mismo cuerpo: el mismo acuse más `"repetido":true`.

### 2.2 Pestaña ↔ receptor (`GET /ws`, WebSocket)
- Al aceptar la conexión, revisa `Origin`, que debe estar en `ORIGENES`; si no, 403.
- **Apagado** (variable o interruptor guardado): HTTP 503 `{"t":"estatico"}`.
- La pestaña no envía nada; lo que mande se ignora. Todos los mensajes llevan `"v":2`.
- Campos de vigencia (en `todo`, `cambios`, `vigencia` y `sin-fuente`):
  - `revision`: seq del último lote de cambios aplicado (0 si ninguno);
  - `verificadoEn`: ms de la última verificación de la fuente (lote completo o latido coherente), o `null`;
  - `caducaEn`: `verificadoEn + 120000`, o `null`. **Sale de lo guardado, nunca de la hora de conexión**;
  - `ahora`: hora del servidor al emitir el mensaje;
  - `fuente`: `"viva"` si `ahora < caducaEn`; si no, `"sin-fuente"`.

| Mensaje | Cuándo | JSON |
|---|---|---|
| Todo | al abrir, al reconectar y cuando la fuente vuelve | `{"v":2,"t":"todo","revision":13,"verificadoEn":1766400000000,"caducaEn":1766400120000,"ahora":1766400005000,"fuente":"viva","estados":{"<id>":"pocas",…},"ropa":{"<ficha>":"agotado",…}}` |
| Cambios | cada lote aplicado con cambios | `{"v":2,"t":"cambios","previa":12,"revision":13,"verificadoEn":…,"caducaEn":…,"ahora":…,"fuente":"viva","estados":{"<id>":"agotado"},"ropa":{"<ficha>":"pocas"}}` |
| Vigencia | cada latido coherente (sin cambios) | `{"v":2,"t":"vigencia","revision":13,"verificadoEn":…,"caducaEn":…,"ahora":…,"fuente":"viva"}` |
| Sin fuente | la alarma, al pasar `caducaEn` sin otra verificación | `{"v":2,"t":"sin-fuente","revision":13,"verificadoEn":…,"caducaEn":…,"ahora":…,"fuente":"sin-fuente"}` |
| Estático | interruptor apagado; luego cierre 4000 | `{"v":2,"t":"estatico"}` |

- **`estados`** (catálogo): id de la variante, el mismo de `catalog.json`. **`ropa`**: id de la ficha de Ropa del manifiesto (§3). Van en campos separados; **el id Nexora de Ropa nunca sale a la pestaña**.
- Una parte con `fin:false` puede llegar como `cambios`: no renueva `verificadoEn`/`caducaEn` (vienen los guardados).

**Regla de vigencia (pestaña, sin red):**
- Al recibir `todo`, `cambios` o `vigencia` con `fuente:"viva"`: `plazoLocal = relojMonótono() + (caducaEn − ahora)` (por ejemplo `performance.now()`). No se compara `caducaEn` con el reloj del dispositivo, que puede estar mal.
- La pestaña confía en el estado solo mientras `relojMonótono() < plazoLocal`. Al pasar el plazo, sin necesidad de ningún mensaje, todo lo confirmado se muestra «Consultar». Con `fuente:"sin-fuente"`, `caducaEn:null` o un `sin-fuente`, igual.
- Lo que no aparece en `estados`/`ropa` sigue estático.
- Así se distingue «sin cambios» (llega `vigencia` cada ~60 s y el plazo se renueva) de «conexión muerta» (no llega nada y el plazo vence a los 120 s).

**Regla de revisión:**
- `todo` siempre reemplaza todo el estado y la revisión, aunque la revisión baje.
- `cambios` se aplica solo si `previa` es igual a la revisión de la pestaña; `vigencia` solo si su `revision` es igual. Si no, hay un hueco: la pestaña deja de confiar («Consultar») y reconecta para recibir `todo`.
- Un mensaje con `v` distinto de 2: la tienda queda estática.

**Regla de reconexión:**
- Al abrir y en cada reconexión, el servidor manda `todo` completo; la pestaña no pide nada.
- Tras `estatico` no se reconecta en esa visita. **Decidir por el mensaje `estatico`, no por el código de cierre:** en workerd local el evento `close` 4000 llegó ~10 s después (§9.4).
- Tras un error o un cierre de otro tipo: retroceso largo con tope (por ejemplo 5 s, 30 s, 2 min y luego cada 10 min). El navegador no puede leer el 503 y solo ve un error; sin retroceso, las pestañas gastarían el cupo con el borde apagado.
- Tras detectar un hueco de revisión: una reconexión inmediata, y luego el mismo retroceso.

## 3. Ropa: correspondencia privada con manifiesto (solo ficticia en el repo)
- En la API, `AREA_BY_CATEGORY` no tiene Ropa. Con el criterio de la ruta pública, el lector **nunca** proyecta Ropa. No se amplió la publicación.
- **Manifiesto publicado** (`ROPA_FICHAS`, variable pública del Worker): lista JSON de los ids de las fichas de Ropa publicadas en la web, sin repetidos, cada uno `^[A-Za-z0-9-]{1,64}$`. La genera la tienda en su compilación.
  - **Huella:** `sha256_hex(fichas ordenadas con sort() de JS, unidas con "\n")`, en UTF-8. No depende del orden de la lista.
- **Mapa** (`ROPA_MAPA`, secreto del Worker con `wrangler secret put`, **nunca en el repo**):
  `{"manifiesto":"<huella>","pares":[{"nexora":"<uuid de variante>","ficha":"<id de ficha>"},{"nexora":"…","ficha":"…","retirado":true}]}`
- **Se rechaza el mapa ENTERO** (Ropa queda estática y los estados de Ropa guardados dejan de servirse) si: el JSON no es válido; un par no es válido; hay más de 500 pares; una variante aparece dos veces; **dos pares activos apuntan a la misma ficha**; o **`manifiesto` no coincide con la huella de `ROPA_FICHAS`**. Lista de pares, no objeto, porque `JSON.parse` colapsa claves duplicadas sin avisar.
- **Se filtran** (sin estado vivo): los pares con `retirado:true` y los pares cuya ficha no está en `ROPA_FICHAS`.
- **Procedencia aparte:** el receptor guarda Ropa como `r:<id Nexora>` y la emite en el campo `ropa` con el id de la ficha, solo para pares vigentes. Un par retirado después deja de servirse aunque su estado siga guardado.
- **Lector** (solo con `STOCK_VIVO_ROPA=on`, apagado por defecto): pide los ids de `ropa` del `hola`; para cada uno exige variante y producto activos, sin kit ni servicio, en la rama web y precio > 0.
  - Variante inactiva o precio 0 → «consultar».
  - Variante inexistente o de otra sucursal → sin estado (estática); si antes se había enviado, «consultar».
  - **Nunca «disponible» sin dato.**
- **Pendiente de decisión:** que el receptor elija qué variantes mira el lector (quien tenga el secreto podría pedir el estado grueso de cualquier variante de la rama web); confirmar que las 56 tienen pareja en Nexora. **NO COMPROBADO.** Antes de publicar, las 56 se validan aparte con su export privado; **esa lectura no se hizo**.

## 4. No duplicación
- En el lector: deduplicación por variante (catálogo y Ropa separados) contra lo que el receptor confirmó, sembrada en cada `hola`; solo avanza con el acuse exacto.
- En el receptor: seq exacto (`último + 1`) más el reintento idempotente (mismo seq y misma huella).
- Un solo lector, por el candado de sesión. Si dos lectores llegaran a enviar a la vez, el seq rechaza al segundo con 409, y ese lector vuelve a saludar.

## 5. Capacidad (estimación; NADA MEDIDO en producción)
- **Base de datos.** Una conexión extra, y por vuelta dos consultas mínimas: el candado y un rango por índice `(branchId, id)`. Con 1,5 s son unas **1,3 consultas por segundo** (unas 115.000 al día). Con eventos, una consulta de productos por lote, más otra de variantes si Ropa está encendida. La conciliación es una consulta como la de la ruta pública, unas 5 al día.
- **Avisos al Worker/DO.** Latidos: hasta 1.440 al día. Cambios: como máximo un POST por vuelta con cambios (**NO MEDIDO**; con 300 a 600 lotes al día, unos 2.000 a 2.500 POST al día). Conexiones de pestañas: una petición por visita. Alarmas: una por verificación como máximo.
- **Mensajes salientes nuevos (v2):** cada latido coherente manda `vigencia` a **cada pestaña abierta**: ~1 mensaje por minuto por pestaña (unos 100 B). Con N pestañas abiertas todo el día: 1.440 × N mensajes al día.
- **Cupo gratis de Cloudflare.** Durable Objects: 100.000 peticiones y 13.000 GB-s al día. Mensajes WebSocket entrantes cuentan 20:1 (las pestañas no envían). Si los **salientes** cuentan: **NO COMPROBADO**.
  - **Duración, riesgo.** El latido de 60 s despierta el DO cada minuto. Si hiberna unos 10 s después de cada evento: ~1.800 GB-s al día. Si no llegara a hibernar nunca: 86.400 s × 0,128 GB ≈ **11.000 GB-s al día, cerca del tope**.
- **Salida de Render:** cuerpos de 100 B a 20 KB, unos pocos MB al día.

## 6. Qué queda para medir el consumo — TODO **NO PROBADO** hasta una vista privada autorizada
Nada de esto se midió; workerd local no factura ni hiberna como Cloudflare. A medir en la vista privada (paso 4 de §8), 24 a 48 h:
1. **GB-s del DO** por día y por hora (duración facturada). **NO PROBADO.**
2. **Peticiones** al Worker y al DO por día: `/ingest` (latidos + cambios + hola), `/ws` (aperturas y reconexiones) y alarmas. **NO PROBADO.**
3. **Mensajes WS salientes** por día (`todo`, `cambios`, `vigencia`, `sin-fuente`) y si cuentan en la factura. **NO PROBADO.**
4. **Conexiones simultáneas**: máximo y promedio de pestañas abiertas. **NO PROBADO.**
5. **Si el DO hiberna de verdad** entre latidos con pestañas conectadas (y cuánto tarda en hibernar). **NO PROBADO.**
6. **Frecuencia real de latidos y de `vigencia`**: 1 por minuto esperado sin ventas; con ventas, los `cambios` con `fin` los sustituyen. **NO PROBADO.**
7. **Condiciones de detención al 70 %**: apagar el borde (nivel 2 de §7) si cualquiera de estas llega al 70 % del cupo diario gratis: **9.100 GB-s**, **70.000 peticiones del DO**, **70.000 peticiones del Worker**. Si los mensajes salientes resultan facturables, añadirlos con el mismo umbral. Revisar al menos 2 veces al día durante la medición. **NO PROBADO** (umbrales en papel; nadie los vigila todavía).
- CPU y memoria de la API con el lector encendido, y conexiones a la base. **NO PROBADO.**

## 7. Apagado (3 niveles)
1. **API:** `STOCK_VIVO_ENABLED` vacío o distinto de `on`. El lector no arranca: no hay conexión ni bucle. A los 120 s de la última verificación el receptor avisa «sin fuente»; aun sin ese aviso, las pestañas pasan solas a «Consultar» al vencer `caducaEn`. Cambiar la variable en Render reinicia la API: **hacerlo con las cajas cerradas**.
2. **Borde:**
   - variable `STOCK_VIVO_EDGE` distinta de `on`: 503 `estatico` a las pestañas nuevas y cierra las abiertas con el siguiente envío o alarma. Cambiarla redespliega el Worker.
   - Interruptor guardado: el mensaje firmado `interruptor` con `encendido:false`. Inmediato. **Ningún código de esta rama lo emite todavía** (necesita el secreto y el `seq` vigente de `hola`). Hoy, los apagados reales son la variable y el nivel 1.
3. **Tienda:** quitar la URL del WebSocket o la bandera del lado de Dot, y volver a compilar. Queda estática, como hoy.

## 8. Pasos de aprobación (cada uno con «sí» explícito de Marcos)
1. **Revisión.** Revisión independiente y CI 3/3 en el SHA exacto que se vaya a publicar. Prueba conjunta con la pestaña de Dot ajustada a v2.
2. **Publicar la API.** Fusionar a `nexora-cloud` y desplegar en Render **con las cajas cerradas** y con el «listo» de Marcos. La bandera sigue apagada.
3. **Cloudflare.** Crear el Worker y el DO desde `wrangler.toml.example`, y los secretos `STOCK_VIVO_SECRET` (el mismo de la API) y, si se aprueba, `ROPA_MAPA` con `ROPA_FICHAS` (tras validar las 56 con el export privado).
4. **Vista privada para medir** (§6): en la API `STOCK_VIVO_URL`, `STOCK_VIVO_SECRET` y luego `STOCK_VIVO_ENABLED=on` (reinicia: cajas cerradas); en el borde `ORIGENES` solo con una vista privada.
5. **Encender para el público:** `ORIGENES` de macgen.store y activar el lado de la tienda (Dot). Ropa solo con decisión aparte (`STOCK_VIVO_ROPA=on`).

## 9. Pruebas
**Ejecución local:** PostgreSQL 16.15 propio en `/tmp/n1-035b-pg`, como usuario `postgres`, con las migraciones reales; sin heredar `DATABASE_URL` (solo `NEXORA_TEST_PG_URL` a esa base local). En el CI corre con PostgreSQL embebido. Todos los datos, ids, fichas y mapas son **ficticios**.

### 9.1 `tests/stock-vivo-unidad.test.ts` (11, sin cambios)
Apagado sin lector ni temporizadores; configuración inválida no arranca; sin controladores; configuración; solo https; corte del estado; deduplicación; 00:05 RD; URL de una conexión; `detener()` corta un envío colgado; el registro no copia mensajes de Prisma.

### 9.2 `tests/stock-vivo-edge.test.ts` (26: 10 adaptadas a v2 + 16 nuevas)
Simulación del DO con transacción todo-o-nada, tope de 128 claves por `put` y fallo inyectable (`tests/stock-vivo-sim.ts`), y una **pestaña de referencia** (`PestanaSimulada`) que aplica las reglas de §2.2 con su propio reloj monótono.
- De las 12 anteriores, las 2 de Ropa (`todo` con id de ficha y «sin pareja») se reescribieron en las nuevas de Ropa con manifiesto. Las 32 restantes de las 34 anteriores siguen, adaptadas a v2.
- Adaptadas: firma buena y mala; ventana; seq viejo y reintento idéntico (mismo acuse con `repetido`); carga con cantidad, estado inválido y `v:1` → 400; origen 403; «sin fuente» al vencer `caducaEn` y vuelta con `todo`; `hola`; interruptor guardado; interruptor por variable.
- Nuevas:
  - acuse con `seq`, `lote` y `aplicados`;
  - seq con hueco → 409 sin avanzar;
  - latido con revisión ajena → 409 y la fuente no se renueva;
  - **lote parcial** (`fin:false`): aplica estados, no marca viva, no pone alarma; con `fin:true` pasa a viva; otra parte no final no renueva `caducaEn`;
  - **atomicidad**: 200 cambios (2 `put`), falla el segundo → 503, `seq`, `cursor` y estados intactos, sin difusión; el reintento del mismo cuerpo se aplica entero (no `repetido`);
  - **snapshot al abrir** con `revision`/`verificadoEn`/`caducaEn`/`ahora`, sin y con fuente;
  - **snapshot al reconectar** tras perder dos lotes: revisión nueva y `caducaEn` de lo guardado (reconectar no «refresca» una fuente muerta);
  - **caducidad sin red** en la pestaña, con un reloj de dispositivo que no coincide con el del servidor;
  - **aviso de vigencia sin cambios**: tres latidos renuevan el plazo; la pestaña sigue confiable 180 s después;
  - hueco de revisión en la pestaña → deja de confiar y se repara con `todo`;
  - Ropa aparte con id de ficha, sin id Nexora en la pestaña;
  - procedencia: id del mapa como catálogo o id fuera del mapa como Ropa → 400;
  - par retirado y ficha fuera del manifiesto: sin estado vivo, nunca «disponible»;
  - par retirado después: deja de servirse aunque siga guardado;
  - destino duplicado, variante repetida, manifiesto distinto o JSON inválido → mapa rechazado entero;
  - la huella del manifiesto no depende del orden.

### 9.3 `tests/stock-vivo-postgres.test.ts` (15: 11 adaptadas + 4 nuevas; base real y receptor por HTTP local)
- Adaptadas: bandera apagada sin conexiones; arranque con conciliación completa sin cantidades y mismo conjunto que la ruta pública; ajuste → `stock.changed` → `agotado`; sin cambio de estado no hay envío; otra sucursal o evento forjado no se envían; dos lectores, uno envía; reinicio desde el cursor sin duplicar; vencimiento en la conciliación de las 00:05 RD; conciliación cada N horas (ahora también: el arranque sin diferencias manda `hola` + `latido`); cursor caducado.
- Ropa ficticia ampliada: con pareja → `disponible` en `ropa` (nunca en `cambios`); inactiva → `consultar`; sin variante en Nexora, de otra sucursal o sin pareja → sin estado; al desactivarse → `consultar`; ningún id Nexora en la pestaña.
- Nueva: **acuse ausente, de otra seq, de otro lote o parcial** (un servidor intermedio manipula la respuesta): el lector no avanza `seq`, cursor ni deduplicación; al saludar de nuevo converge sin duplicar (reenvía solo si no se había aplicado).
- Nueva: **atraso de 500 eventos o más** (510 avisos ficticios): la vuelta manda `cambios` con `fin:false` y ningún latido, aunque ya tocara; la fuente sigue sin verificar; la vuelta siguiente, ya al día, manda el latido y queda viva.
- Nueva: **4xx del borde** (redespliegue con el mapa de Ropa rechazado a mitad): la vuelta falla con 400, la siguiente saluda de nuevo, deja de mandar Ropa y envía el cambio del catálogo; el cursor llega al último evento.
- Nueva: **conciliación en varias partes** (210 variantes ficticias): la primera parte va con `fin:false` y la segunda con `fin:true`; si la segunda falla, la fuente sigue «sin fuente», el cursor no avanza y no hay latido; al reanudar llega la parte final y queda viva.

### 9.4 workerd local (Miniflare 4 con workerd `2026-07-30`, instalado temporalmente fuera del repo y borrado al terminar)
Bundle de `src/worker.ts` con esbuild y DO con SQLite. **12 comprobaciones en verde:** 101 y `todo` v2 sin fuente al abrir; origen ajeno 403; lote de 301 cambios (>128 claves) aplicado en `storage.transaction` real con acuse correcto; la pestaña recibe `todo` viva con Ropa aparte y sin id Nexora; reintento idéntico → mismo acuse con `repetido`; latido → `vigencia`; seq con hueco y latido con revisión ajena → 409; parte no final aplicada sin renovar `verificadoEn`; reconexión con snapshot completo, revisión nueva y el `verificadoEn` del último latido; `hola` con revisión y Ropa aparte; interruptor → `estatico` y 503 a las nuevas. **Alarma real:** tras un latido, `sin-fuente` llegó a los 120,0 s.
- Hallazgo: con un cliente WebSocket real por TCP, el evento `close` con código 4000 llegó **~10 s** después del mensaje `estatico` (el cliente quedó en CLOSING). No depende de nuestro `webSocketClose` (probado quitándolo). Por eso la regla de §2.2 decide por el mensaje.
- No es evidencia de Cloudflare: no prueba facturación, hibernación real ni límites de la cuenta.
- Los scripts de esta prueba no quedan en el repo: no se puede repetir desde la rama ni corre en CI. Corrió sobre `4817d03` (el receptor no cambió después).

### 9.5 Mutaciones (23 nuevas, todas en rojo; `git diff` limpio al terminar)
Seq con hueco aceptado; latido con revisión ajena; parte no final marca viva; sin transacción; fuente viva pasado `caducaEn`; `caducaEn` desde la hora de conexión; sin aviso de vigencia; manifiesto sin comparar; destino duplicado; variante repetida; par retirado sin filtrar; ficha fuera del manifiesto sin filtrar; id del mapa como catálogo; Ropa fuera del mapa; Ropa retirada sale con id Nexora; lector acepta acuse de otra seq; sin huella; parcial; no vuelve a saludar tras acuse malo; `fin` en todas las partes; `hola` reinicia el reloj del latido; latido con eventos pendientes; no saludar tras un 4xx.
- «Acuse sin huella» sobrevivía en la primera versión de las pruebas; se añadió el caso «otro lote» y quedó en rojo.
- Las dos últimas salieron de una revisión posterior: eran defectos reales del primer commit v2 (`4817d03`), corregidos en `112876aef17519cece7aedac777c7b0e465c40ca`.
- Las 19 mutaciones de la versión anterior no se volvieron a correr.
- Sin mutación: la exclusión de Ropa del catálogo en el lector (`proyectar`), porque la ruta pública ya no proyecta Ropa; queda como defensa.

### 9.6 Otras suites y comprobaciones
`public-catalog` (69), `realtime` (6), `retencion-seguridad-postgres` (3), `fusion-banderas-apagadas` (9), `cloud-deploy`, `rutas-permiso`, `configuracion-pruebas` y `sql-sin-unsafe` en verde (179 pruebas en 11 archivos, con las de stock vivo). `pnpm typecheck` (API y web), `eslint` de los archivos tocados y `tsc --strict` del cascarón del borde, en verde.

**CI:** ver §11.

## 10. NO PROBADO / límites
- Cloudflare real: hibernación facturada, alarmas, límites de la cuenta y el código 101 detrás del proxy de Cloudflare (solo workerd local, §9.4).
- Todo el consumo de §6.
- El lector contra la base de Render; la pérdida del candado si el pool de Prisma recicla la conexión (el seq exacto evita el doble envío, pero la carrera no se probó); el candado de sesión no sirve detrás de PgBouncer en modo transacción (NO COMPROBADO qué usa Render).
- El lado de la tienda con v2: Dot debe ajustar su contrato (`8047d26`, privado) a §2.2. La pestaña de referencia de las pruebas no es la de la tienda.
- La lista real de las 56 de Ropa, sus parejas y el manifiesto publicado: no se leyó el export privado.
- Una variante publicada más allá del tope `PUBLIC_CATALOG_MAX_PRODUCTS` (5.000): el aviso la proyecta, pero la ruta pública no la muestra.
- El ETag de la ruta pública sigue como posible reconciliación de la tienda, no como sustituto de los avisos.

## 11. Commits y CI
- Código v2: `ca20ce31863cb18237f3718806ebfbaf1e00d396`, `4817d03232482d803862f6d76e8d7bf07a7056cb` (CI run `51060701733`, 3/3 en verde) y `112876aef17519cece7aedac777c7b0e465c40ca` (último con código).
- CI de `112876aef17519cece7aedac777c7b0e465c40ca`: run `51069230998`, con `verify`, `windows-installer` y `render-images` en verde. En `verify` corrieron `stock-vivo-unidad` (11), `stock-vivo-edge` (26) y `stock-vivo-postgres` (15, PostgreSQL embebido), dentro de 207 archivos en verde.
- Las actas van en commits aparte con `[skip ci]`.
- Nada desplegado ni encendido; sin Render, Cloudflare remota, POS ni base real.
