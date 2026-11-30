# Avisos de reposición («Avísame cuando llegue») — contrato v1

Estado: **preparado, NO desplegado, APAGADO por defecto** (rama `claude/web-stock-avisos`, 30-nov-2026). Decisión de Marcos (30-nov): cuando un producto o variante está agotado, el cliente deja su correo y recibe un aviso cuando la mercancía entra al sistema.

## Cómo se prende (dos interruptores)

| Dónde          | Variable                      | Efecto                                                                                                                                                                |
| -------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API            | `STOCK_ALERTS_ENABLED=true`   | Sin ella (por defecto) `POST /api/public/stock-alerts`, `GET …/status` y `GET …/confirm/:token` responden **404**. La baja (`…/unsubscribe/:token`) funciona siempre. |
| Tienda (build) | `VITE_FEATURE_STOCK_ALERTS=1` | Sin ella el formulario no existe. Además la tienda consulta `GET …/status` y solo muestra el formulario si responde 200 `{enabled:true}`.                             |

La tienda deriva la URL de avisos de `VITE_CATALOG_API_URL` (`…/api/public/catalog` → `…/api/public/stock-alerts`). Hay que añadir el origen de la API a `connect-src` de la CSP de `render.tienda.yaml` (ya pendiente para el catálogo en vivo).

## Flujo

1. Ficha: variante agotada → formulario (correo + casilla de consentimiento). El respaldo estático nunca muestra el formulario (sin API no hay estado).
2. `POST /api/public/stock-alerts` `{email, variantId, consent:true, website:""}` → **202** `{ok:true,message}` siempre igual (exista o no el correo, la variante o el límite por correo). Errores solo de forma: 400 (correo/consentimiento/variante mal formados), 429 (tope por IP).
3. Si la variante existe, está publicada y sigue agotada, se guarda la solicitud `pendiente` y se encola un correo de **confirmación** con enlace (`/api/public/stock-alerts/confirm/<token>`, vale 7 días). Sin confirmar no se manda nada más.
4. Confirmada (`confirmado`): cuando la existencia vendible de la variante pasa de ≤ 0 a > 0 por una entrada de mercancía o ajuste, se encola UN aviso a todos los confirmados y la solicitud pasa a `enviado`. Nunca se duplica (UPDATE atómico `WHERE status='confirmado'` + clave única `(solicitud, tipo, ciclo)`).
5. Cada correo lleva enlace de baja (`…/unsubscribe/<token>`) y las cabeceras `List-Unsubscribe` + `List-Unsubscribe-Post`: los clientes de correo (Gmail, Apple Mail) hacen la baja de **un clic** con un POST. La baja pasa la solicitud a `baja` y cancela lo encolado.

**Decisión de seguridad (escáneres de enlaces):** muchas pasarelas de correo abren por GET todos los enlaces de un mensaje. Por eso un `GET` a confirmar o a baja **nunca cambia nada**: muestra una página con un botón que hace el `POST`. Si el enlace de baja del cuerpo del correo debiera actuar con un solo GET (literalmente «un clic» sin botón), un escáner daría de baja o confirmaría solo; se descartó. Es un cambio de una línea si Marcos prefiere lo contrario. 6. Si se agota otra vez y la persona (ya confirmada antes) lo vuelve a pedir, pasa de `enviado` a `confirmado` con ciclo nuevo y recibe un segundo aviso (sin otra confirmación). Tras una baja, volver a pedir exige confirmar de nuevo (tokens nuevos).

## Datos (migración aditiva `202611300002_stock_alerts`)

- `StockAlertRequest`: `tenantId`, `email` (minúsculas), `productId`, `variantId`, `status` (`pendiente|confirmado|enviado|baja`), `consentAt` + `consentVersion`, `confirmToken`, `unsubscribeToken` (aleatorios de 256 bits), `cycle`, fechas. Único `(tenantId, email, variantId)`.
- `StockAlertNotice` (outbox): `kind` (`confirm|restock`), `cycle`, `toEmail`, `subject`, `body`, `status` (`queued|sent|failed|expired|cancelled`), `attempts`, `nextAttemptAt`. Único `(requestId, kind, cycle)`. Al enviarse se **borran el cuerpo y `unsubscribeUrl`** (llevan enlaces con token). Los tokens de `StockAlertRequest` se guardan **en claro** (aleatorios de 256 bits; el de baja hace falta para armar el aviso futuro) y no salen en el paquete de baja de cliente (`SENSIBLES`). `StockAlertNotice.requestId` tiene llave foránea con `ON DELETE CASCADE`.
- **tenantId + RLS:** esta línea de la base (tienda) no tiene tabla `Tenant`, así que `tenantId` es un `uuid` sin llave foránea ni valor por defecto en la base (si el código olvidara fijarlo, la inserción falla en vez de caer en un tenant equivocado), con la misma política que `producto-nexora` (`app.tenant_id` por transacción, rol `nexora_tenant_runtime`). El servidor lo fija desde `STOCK_ALERT_TENANT_ID` (por defecto el mismo uuid que `producto-nexora`); el cliente jamás lo envía (los campos extra del JSON se ignoran). Todo acceso del módulo corre en `withTenant`: `set_config('app.tenant_id', …, true)` y `SET LOCAL ROLE nexora_tenant_runtime` si el rol existe y la conexión es miembro (si el usuario de la base no pudo crearlo, la migración lo omite sin romperse y la política sigue vigente para cualquier rol que no sea el dueño de la tabla). Prueba contra Postgres real con un rol que NO es el dueño.
- La migración solo crea tablas, índices, política y rol (las políticas se crean solo si faltan; sin `DROP`); se puede correr dos veces (hay prueba) y no deja deriva contra `schema.prisma`. Sin datos: nacen vacías. **Para Marcos:** `producto-nexora` dice «jamás aplicar [las migraciones de Tenant] a la tienda»; esta migración NO crea `Tenant` ni toca tablas existentes, pero sí agrega a la base de la tienda el rol `nexora_tenant_runtime` y una política RLS.
- `apps/api/src/baja.ts` (baja de cliente) se tocó porque su prueba exige clasificar toda tabla nueva: ambas tablas pertenecen a la sucursal por su variante.

## Disparador sin frenar al POS

`inventory.stockChange` (único punto que mueve `Variant.stock`) llama a `noteStockEntry` solo cuando `qty > 0`: anota en memoria el id si la existencia pasó de ≤ 0 a > 0. No toca la base ni la red y un fallo suyo no afecta la operación. `StockAlertsWorker` (solo si está encendido): ~3 s después de una anotación (y cada minuto como barrido de respaldo, por si el proceso reinició o la transacción tardó) vuelve a leer la existencia **ya confirmada** con la misma fórmula del catálogo público (existencia menos lotes vencidos), encola los avisos con `safeAfterCommit` y envía lo pendiente. Si la transacción del POS se deshace, no se avisa a nadie. **Alcance:** avisa ante CUALQUIER entrada de existencia vendible por `stockChange` con `qty > 0` (compras, ajustes, y también devoluciones de clientes, anulaciones de venta y traslados que reponen), no solo recepciones de mercancía. Es una señal en memoria (relectura a los ~3 s y barrido de 60 s), no un gancho dentro de cada commit. `StockAlertsWorker.tick` tiene prueba contra Postgres real.

## Correo (interfaz `Mailer`)

| Proveedor              | Cuándo                                                              | Qué hace                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outbox` (por defecto) | `STOCK_ALERT_MAILER` vacío/`outbox` o faltan claves                 | Guarda el aviso en `StockAlertNotice` (`queued`) y **no envía nada**.                                                                                                                                                   |
| `resend`               | `STOCK_ALERT_MAILER=resend` + `RESEND_API_KEY` + `STOCK_ALERT_FROM` | `POST https://api.resend.com/emails` con cabeceras `List-Unsubscribe`. Reintenta 429/5xx (hasta 5 intentos con espera creciente de 5 min); 4xx = `failed`. Avisos sin enviar vencen: confirmación 2 días, reposición 7. |

La clave solo vive en el entorno del servicio. En pruebas, un `resend` sin `fetch` inyectado se degrada a `outbox`: jamás sale correo real. Plantillas en español, cortas, con enlace de baja y sin datos internos (ni cantidades, ni precios, ni SKU).

## Protecciones

Validación estricta del correo (sin saltos de línea, ≤ 254, TLD de letras) y `variantId` uuid; campo trampa `website` (lleno = mismo 202 sin guardar); tope por IP (`STOCK_ALERT_IP_RATE_LIMIT` 10/min y `STOCK_ALERT_IP_HOURLY_LIMIT` 30/h → 429; **sin Cloudflare delante de Render la «IP» es la del proxy y estos topes pasan a ser globales**, igual que el del catálogo) y por correo (`STOCK_ALERT_EMAIL_HOURLY_LIMIT` 3/h → mismo 202 sin procesar; la clave del límite es un hash); respuesta idéntica exista o no el correo (sin enumeración); nunca se registra un correo completo (logs solo `name`/`code`, sin `message` de Prisma); preflight CORS atendido por `PUBLIC_CATALOG_ORIGINS` (`stockAlertsPreflight` en `main.ts`, antes del CORS global, que solo permite `WEB_ORIGIN`); nginx (`/api/` sin caché ni límite de métodos; su CSP permite `form-action 'self'` y estilo en línea) deja pasar el POST y las páginas; páginas de confirmar/baja con `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, CSP estricta y sin eco del token.

## Variables de entorno nuevas

| Variable                                                                                     | Por defecto                            | Efecto                                                                                                            |
| -------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `STOCK_ALERTS_ENABLED`                                                                       | `false`                                | Interruptor general.                                                                                              |
| `STOCK_ALERT_TENANT_ID`                                                                      | `00000000-0000-0000-0000-000000000001` | `tenantId` de las filas (uuid).                                                                                   |
| `STOCK_ALERT_API_URL`                                                                        | —                                      | Base pública de esta API para los enlaces de los correos. Obligatoria si se enciende.                             |
| `STOCK_ALERT_STORE_URL`                                                                      | —                                      | Base de la tienda para el enlace al producto.                                                                     |
| `STOCK_ALERT_MAILER`                                                                         | `outbox`                               | `outbox` o `resend` (alias de `MAIL_PROVIDER`: el proveedor es único y también sirve a las cuentas de la tienda). |
| `RESEND_API_KEY`, `STOCK_ALERT_FROM`                                                         | —                                      | Solo con `resend`. Secretos: solo en el entorno.                                                                  |
| `STOCK_ALERT_IP_RATE_LIMIT`, `STOCK_ALERT_IP_HOURLY_LIMIT`, `STOCK_ALERT_EMAIL_HOURLY_LIMIT` | 10 / 30 / 3                            | Topes.                                                                                                            |
| `VITE_FEATURE_STOCK_ALERTS` (tienda)                                                         | apagado                                | Interruptor de la tienda.                                                                                         |

## Límites conocidos y decisiones pendientes de Marcos

- **Proveedor de correo y dominio del remitente:** no hay ninguno decidido. Hasta entonces: `outbox` (no se envía nada). Resend exige verificar el dominio del remitente (registros SPF/DKIM).
- El enlace al producto usa el slug `nombre-<6 del id>`; si dos productos comparten nombre y el catálogo les añade sufijo, el enlace puede no coincidir (cae en «no encontrado»; muy raro).
- Los avisos son por variante; no hay aviso «a nivel producto» (la ficha lo pide por variante agotada).
- Una solicitud solo se acepta mientras la variante está agotada según la API (hasta 45 s de retraso respecto al POS): quien la pida justo al reponerse no recibe nada y puede entrar a comprar.
- No hay pantalla en el POS para ver la cola; se consulta la tabla `StockAlertNotice`.
- Retención: los cuerpos se borran al enviar; las filas no se purgan solas todavía (pendiente de la política de retención de Marcos).
