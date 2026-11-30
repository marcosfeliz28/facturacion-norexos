# Cuentas de la tienda y fidelidad del 10 %

Pedido de Marcos (30-nov-2026): «la opción de hacerse una cuenta, y después de cinco compras de más de cinco mil pesos cada una, si pagan en efectivo o transferencia, tienen 10 % de descuento en todo producto, a excepción de las proteínas de cinco libras».

**Estado: construido y probado, APAGADO.** `LOYALTY_ENABLED` (API) y `VITE_ACCOUNTS_ENABLED` (tienda) valen falso por defecto: con ambos apagados nada cambia (las rutas de cuentas dan 404, la venta es idéntica y Mi espacio conserva los botones «Próximamente»).

> **No encender `LOYALTY_ENABLED` hasta que la caja del POS envíe `applyLoyalty`** (siguiente paso, abajo). Encendido sin eso, la tienda diría «Tienes 10 %» y la caja no lo aplicaría.

## Reglas (todas en funciones puras: `packages/shared/src/index.ts`, sección «Fidelidad»)

| Regla                                                                                                                                                                                                                                                                                                                                 | Dónde se decide                                      | Prueba                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- |
| Cuenta una compra: factura activa (no anulada), del cliente vinculado a la cuenta, **hecha después de crear la cuenta** (no retroactiva), total **estrictamente mayor** a RD$ 5,000.00 (con ITBIS), sin devoluciones, sin saldo por cobrar y pagada **completa** con pagos verificados de efectivo (también en US$) y/o transferencia | `countsAsLoyaltyPurchase`                            | `packages/shared/src/loyalty.test.ts`     |
| Cinco compras cualesquiera (no seguidas); si una se anula o se devuelve, deja de contar                                                                                                                                                                                                                                               | `loyaltyProgress`                                    | ídem + `tests/fidelidad-postgres.test.ts` |
| Beneficio: desde la 5.ª compra que cuenta, 10 % en cada línea de las ventas siguientes, como **descuento de línea** (nunca cambia el precio del producto ni el catálogo)                                                                                                                                                              | `loyaltyLineDiscount` + `SalesController.complete`   | `tests/fidelidad-postgres.test.ts`        |
| Margen de Marcos: `(cobrado − costo) / cobrado`, sin restar ITBIS, mínimo 15 %. Si el 10 % lo rompe, se baja el descuento de esa línea hasta el máximo que lo conserva (búsqueda exacta en centésimas, comprobada con el total real de la línea en centavos); si la línea ya está en 15 % o menos, o no tiene costo cargado, ninguno  | `loyaltyLineDiscount`                                | ídem                                      |
| No se suma a otro descuento: gana el mayor entre descuento manual, promoción y fidelidad                                                                                                                                                                                                                                              | `Math.max(manual, promoción, fidelidad)` en la venta | ídem                                      |
| Sin alertas de margen bajo ni de «descuento inusual»; queda `loyalty_discount` en la bitácora, línea por línea (pedido, aplicado, causa del tope o de la exclusión) y `discountRule = "loyalty"`                                                                                                                                      | `sales.ts`, `alerts.ts`                              | ídem                                      |
| Excepción: proteína de 5 libras                                                                                                                                                                                                                                                                                                       | `isLoyaltyExcluded`                                  | ídem                                      |

Decisiones de detalle que tomé (Marcos puede cambiarlas, ver «Decisiones»):

- **Cualquier devolución** de la factura, aunque sea parcial, la saca de la cuenta.
- Una **transferencia cuenta cuando está verificada** (`status = ok`); pendiente de verificación o rechazada, no.
- La propia venta con el 10 % **también cuenta** como compra si su total ya con descuento supera RD$ 5,000.00.
- El cliente debe tener la **cuenta con el correo verificado**; cuentas sin verificar no dan beneficio.
- Una venta **sin conexión** no recibe el beneficio (la caja no puede comprobarlo al capturarla).

## La caja declara el 10 % (`applyLoyalty`)

La caja valida el total (`expectedTotal`) y rechaza la venta si no coincide con el del servidor. Para no romper ninguna venta (ni las ya guardadas sin conexión), el 10 % **solo se aplica si la venta trae `applyLoyalty: true`**; sin el campo todo es igual que antes. Con `applyLoyalty` y un cliente sin beneficio, la venta se rechaza con «Este cliente todavía no tiene el beneficio de fidelidad».

Rutas para la caja (permiso `sale:write`, sin costos en la respuesta):

- `GET /api/loyalty/customers/:id` → `{ enabled, hasAccount, eligible, counted, required, remaining, percent }` (etiqueta «Cliente con 10 %»).
- `POST /api/loyalty/preview` `{ customerId, items:[{variantId, qty, discountPercent, discountAmount?}], globalDiscount }` → descuento y total por línea, **el mismo cálculo** que la venta (la prueba compara los totales). El `total` es el `expectedTotal` que debe enviar la caja.

### Siguiente paso, sin hacer: pantalla del POS

No toqué `apps/web/src/POS.tsx` (2,000+ líneas que calculan los totales en el navegador, también sin conexión): cambiarlo sin poder probar la pantalla es más riesgo que valor. Lo que falta:

1. Al elegir el cliente, llamar `GET /api/loyalty/customers/:id`; si `eligible`, mostrar la etiqueta «Cliente con 10 %».
2. Con la etiqueta puesta y conexión, llamar `POST /api/loyalty/preview` cada vez que cambie el carrito; mostrar el descuento por línea y usar `total` como total de la venta.
3. Enviar `applyLoyalty: true` y `expectedTotal = total` del preview. Sin conexión no se aplica (se vende normal).
4. Prueba de pantalla y revisión del diseño por Dot.

## Proteínas de 5 libras: la regla y la lista

Regla (configurable): **palabra de proteína** en el nombre o la categoría (`proteína, protein, whey, isolate, iso100, isoflex, isopure, isofit, casein, hydrolyzed, hydrowhey, isowhey…`) **y** presentación de 5 libras en el nombre o en los atributos de la variante: «5 lb», «5lb», «5 lbs», «5-lb», «5 libras», «cinco libras», «5 pounds», «2.27 kg», «2,27 kg», «2.268 kg», «2268 g». El número se lee completo: **no** coinciden 15 lb, 25 lb, 4.5 lb, 5.15 lb, 5.83 lb, 1.5 lb, 3 lb, 6 lb (probado).

Configurable en Ajustes (`loyaltyRule`, solo la dueña, `PUT /settings`): `proteinWords` (sustituye la lista de palabras), `excludeIds` (id o SKU que **siempre** se excluye) e `includeIds` (id o SKU que **nunca** se excluye, gana sobre la regla). Para listar lo que la regla deja fuera: `pnpm --filter @fitstore/api exec tsx scripts/loyalty-exclusions.ts` (copia pública de la tienda) o con `--db` (base real; solo lee, sin costos).

**Aviso importante:** el catálogo público que hay en el repositorio (`apps/tienda/public/catalog.json`, instantánea del 29-nov, 963 variantes) llama «Suplementos» a todo y guarda el tamaño **en el nombre** del producto (la variante es «Único»). Esta lista sale de esa instantánea, **no de la base real**; hay que correr el script con `--db` y mostrársela a Marcos antes de encender.

**Excluidos (10):** no llevan el 10 %.

- Gold Standard 100% Whey - Optimum Nutrition - Vanilla Ice Cream / 5 lb
- ISO100 Hydrolyzed - Dymatize - Cookies & Cream / 5 lb
- ISO100 Hydrolyzed - Dymatize - Fruity Pebbles Birthday Cake / 5 lb
- ISO100 Hydrolyzed - Dymatize - Fudge Brownie / 5 lb
- ISO100 Hydrolyzed - Dymatize - Gourmet Chocolate / 5 lb
- ISO100 Hydrolyzed - Dymatize - Gourmet Vanilla / 5 lb
- Isoflex - ALLMAX - Chocolate / 5 lb
- Isoflex - ALLMAX - Vanilla / 5 lb
- IsoWhey - MuscleTech - Vanilla / 5 lb
- Nitro-Tech Whey Gold - MuscleTech - Vanilla Cream / 5 lb

**Para decidir (la regla NO los excluye; sí llevarían el 10 %):**

- Ganador de masa de 5 lb exactas (no es «proteína»): Muscle Milk Pro Series Gainer - Chocolate / 5 lb y - Vanilla / 5 lb.
- Cerca de 5 lb: 100% Mass Gainer MuscleTech 5.15 lb (2); Carnivor Mass 5.83 lb (2); Isopure Vanilla y Low Carb 4.5 lb (2); y los de 6 lb (Mass-Tech Extreme, Mutant Mass, Serious Mass, Super Mass Gainer; 8 en total).
- Para excluir cualquiera de ellos basta ponerlo en `excludeIds`.

**Proteínas sin tamaño en el texto** (la regla no las excluye; confirmar que no son de 5 lb): Animal 100% Whey Protein - Vanilla; Gold Standard 100% Casein - Chocolate Supreme; Grass Fed Whey Protein - Levels; IsoFit Protein - Nutrex (30 servicios); Klean Isolate (516 g); Natural Whey Protein - Pro Performance; Platinum HydroWhey - Velocity Vanilla; Vegan Protein - Alpha. (La regla también se activa con la palabra «Protein» en un producto de maquillaje, p. ej. un tratamiento capilar: solo importaría si dijera 5 lb.)

## Variables de entorno nuevas

| Variable                | Dónde  | Por defecto                               | Para qué                                                                                                                                                                                                                          |
| ----------------------- | ------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOYALTY_ENABLED`       | API    | `false`                                   | Interruptor de cuentas y fidelidad                                                                                                                                                                                                |
| `LOYALTY_BRANCH_ID`     | API    | `main`                                    | Sucursal de las cuentas                                                                                                                                                                                                           |
| `LOYALTY_TENANT_ID`     | API    | `main`                                    | Empresa (`tenantId`) de las cuentas                                                                                                                                                                                               |
| `MAIL_PROVIDER`         | API    | `outbox`                                  | `outbox` (no envía nada) o `resend` (con `RESEND_API_KEY` y `MAIL_FROM` del entorno; mismo proveedor que los avisos de reposición). Si el envío falla, el registro responde igual y no se escribe el correo ni el enlace en logs. |
| `STORE_PUBLIC_URL`      | API    | primer origen de `PUBLIC_CATALOG_ORIGINS` | Base de los enlaces del correo                                                                                                                                                                                                    |
| `VITE_ACCOUNTS_ENABLED` | tienda | apagado                                   | Muestra las cuentas en Mi espacio                                                                                                                                                                                                 |
| `VITE_ACCOUNTS_API_URL` | tienda | hermana de `VITE_CATALOG_API_URL`         | URL de `/api/public/accounts`                                                                                                                                                                                                     |

Ya existente y necesaria: `PUBLIC_CATALOG_ORIGINS` (el origen de la tienda debe estar ahí para el CORS de las cuentas).

## Base de datos

Migración **aditiva** `202611300001_cuentas_fidelidad`: tres tablas nuevas (`StoreAccount`, `StoreAccountToken`, `StoreAccountSession`), vacías, sin tocar ninguna tabla ni fila existente. Cada una lleva `tenantId` y `branchId` y **RLS**:

- La política deja pasar la fila cuando `app.tenant_id` coincide con su `tenantId`, **o cuando `app.tenant_id` no está fijado** (hoy la API no lo fija: el sistema es de una sola empresa y `tenantId`/RLS solo existen en los documentos de arquitectura). Con el valor fijado es estricta; probado con un rol que no es dueño (ve solo su empresa y no puede escribir en otra).
- No se usa `FORCE ROW LEVEL SECURITY`: el rol dueño de las tablas, que es el que usa la API, la salta, como en toda la base. El aislamiento real entre empresas **sigue siendo el filtro del código** hasta que exista un rol de aplicación que no sea dueño y la API fije `app.tenant_id` por transacción. No es un cierre de esa tarea de arquitectura.
- Contraseña: bcrypt coste 12. Tokens y sesiones: solo huella SHA-256.

## Privacidad (Ley 172-13)

- Datos que guarda la cuenta: nombre, correo, teléfono opcional y su huella (últimos 10 dígitos), hash de contraseña. Nada en logs ni en la bitácora.
- **Vínculo con el cliente del POS**, solo tras verificar el correo: (1) cliente activo con el **mismo correo** y sin cuenta; (2) si no, cliente con el **mismo teléfono**, sin cuenta y **sin otro correo guardado**; (3) con cero o varias coincidencias, se crea un cliente nuevo. El teléfono no se puede verificar: por eso nunca se toma un cliente que ya tenga otro correo.
- **Riesgo que queda:** alguien que conozca el teléfono de un cliente que no tiene correo guardado puede crear una cuenta y quedarse con su cliente (verá su avance de compras y ocupará el vínculo). Mitigación sugerida: que la cajera confirme el correo al primer cobro con beneficio, o pedir el correo al registrar clientes en caja.
- Supresión: `DELETE /api/public/accounts/me` (con contraseña) y la anonimización del cliente en el POS borran la cuenta. La baja de sucursal la cubre por `branchId`.

## Decisiones que necesita Marcos

1. **Proveedor de correo.** Con `outbox` nadie recibe el enlace de verificación; hay que contratar/elegir un proveedor y enchufarlo (sin claves en el repositorio).
2. **Lista de excluidas**: revisarla con la base real (arriba) y decidir los ganadores de masa de 5 lb y los de 5.15–6 lb.
3. **Devolución parcial:** hoy cualquier devolución saca la compra de la cuenta. Alternativa: solo si el total que queda baja de RD$ 5,000.00.
4. **Transferencia:** hoy cuenta cuando gerencia la verifica. Alternativa: contarla al cobrar.
5. **Teléfono sin correo** (riesgo de privacidad de arriba): ¿se acepta o se exige el correo del cliente?
6. **Diseño**: Dot decide el diseño de la tarjeta de cuenta/avance (reutilicé el formulario de cotización y los tokens).
7. **Pantalla del POS** (siguiente paso) y **encender** (`LOYALTY_ENABLED`, `VITE_ACCOUNTS_ENABLED`), con el límite de borde de `/api/public/` ya puesto.
