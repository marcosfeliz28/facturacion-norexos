# Diseño del servidor de licencias (PC-19)

Documento de diseño. No hay código de producción en este cambio. Fecha: 28-nov-2026. Autor: Arquitecto (Sonnet), Norexos 1.

**Cómo leer las citas.** El código de licencias NO está en `nexora-cloud`. Se cita como `rama@SHA:archivo:línea`:

| Abreviatura | Rama | SHA |
|---|---|---|
| `IC` | `claude/instalador-cierre` | `df1a0ea7` |
| `PN` | `producto-nexora` | `fd65a54f` (los archivos de licencia de la API y el emisor son idénticos a `IC`; `LicenseSettings.tsx` y `licenseScreen.ts` difieren 13 líneas) |
| `PO` | `claude/panel-operador` | `ceaccbf6` |
| `NC` | `nexora-cloud` | solo trae `docs/coordinacion/PRECIOS_INSTALADO_23NOV.md` |

## 1. Qué existe hoy y qué falta

### Existe (verificado)

| Pieza | Dónde | Estado |
|---|---|---|
| Licencia v3: claims `tenantId, deviceHash, installationId, issuedAt, supportUntil, limits{branches,boxes,users}, status active/revoked` | `IC:apps/api/src/local-license.ts:29-39` | Hecho |
| Firma Ed25519 sobre un arreglo JSON fijo de 11 elementos | `IC:local-license.ts:89-103` (emisor igual: `IC:instalador/tools/licencia-emitir.mjs:56-70`, una prueba exige paridad) | Hecho |
| Validación: instalación, empresa y huella deben coincidir; límites enteros 1..1000; firma base64url de 86 caracteres | `IC:local-license.ts:210-240` | Hecho |
| Varias claves públicas de confianza (rotación): `trustedKeys` + `verifies` prueba todas | `IC:local-license.ts:125-134, 163-166` | Hecho. No hay `kid` |
| Huella de equipo `sha256("nexora-device-v1|MachineGuid")`; si falla la lectura usa el nombre del equipo | `IC:local-license.ts:64-87` | Hecho (la lectura de `MachineGuid` no se probó fuera de Windows, comentario en línea 69) |
| Anti-reemplazo: una licencia con `issuedAt` no mayor al de la guardada se rechaza; una del futuro (>5 min) también | `IC:local-license.ts:248-262` | Hecho |
| Estado v3: escritura siempre si `active`, aunque el reloj esté atrasado o el soporte venza; `revoked` da solo lectura; `fingerprintMismatch` solo frena altas | `IC:local-license.ts:301-325` | Hecho |
| Activación pegando texto (JSON o base64url), también en solo lectura | `IC:local-license.ts:385-401`, ruta `POST /api/local-license/activate` en `:508-526` | Hecho |
| `GET /api/local-license/identity` entrega `installationId, tenantId, deviceHash` | `IC:local-license.ts:377-383, 504-505` | Hecho |
| Cliente de renovación: POST HTTPS con `Bearer PRODUCT_LOCAL_LICENSE_RENEW_TOKEN`, al arrancar y cada hora | `IC:local-license.ts:402-424`, `IC:apps/api/src/main.ts:69-78` | Hecho en el cliente. **No existe el servidor** |
| Límites: `enforceLicenseLimit`, `LICENSE_LIMIT`, `LICENSE_DEVICE_MISMATCH` (409, solo altas) | `IC:apps/api/src/billing-plans.ts:90-117`, `IC:local-license.ts:428-470`, llamado desde `IC:branches.ts:71` y `billing-plans.ts:44`; uso en `IC:admin.ts:1268-1281` | Hecho |
| Pantalla Ajustes → Licencia: muestra estado, copia los 3 códigos, textarea para pegar y activar | `IC:apps/web/src/LicenseSettings.tsx:17-150`, `licenseScreen.ts` (caso `revoked` en `:163`) | Hecho (diseño visual pendiente de ChatGPT) |
| Emisor manual (CLI): `emitir, renovar, mejorar, reemitir, listar, respaldar-registro`, registro `licencias-emitidas.jsonl` con huella sha256 y huella de la clave emisora | `IC:instalador/tools/licencia-emitir.mjs:72-120, 123-488` | Hecho, corre en el equipo de quien emite |
| Rechazo de la clave de pruebas: `license-key-guard.mjs` llamado desde `build.ps1` (solo con `-ProductoLocal`) | `IC:instalador/tools/license-key-guard.mjs:9-13`, `IC:instalador/build.ps1:217-223` | Hecho, con un agujero (ver 3.3) |
| Panel del operador `/plataforma` con autenticación propia (`PLATFORM_ADMIN_TOKEN_SHA256` y `_NEXT` para rotar sin corte, límite de intentos, 404 si falta) | `PO:apps/api/src/platform.ts:62-77`, controlador `:88`, UI `PO:apps/web/src/PlatformPanel.tsx` | Hecho |
| Pagos manuales de la nube, inmutables, con anulación y `operationId` idempotente | `PO:apps/api/prisma/schema.prisma:1458-1488`, migración `202610300002_pla02_*` | Hecho (patrón a imitar) |

### Falta (no existe en ninguna rama revisada)

1. **El servidor emisor**: ningún endpoint ni tabla de licencias en `PO` (no hay modelo `License*` en `PO:schema.prisma`). Hoy una instalación nueva queda en solo lectura hasta que alguien corra el CLI a mano.
2. **Atar a la empresa es nominal.** El instalador no define `PRODUCT_LOCAL_TENANT_ID` (solo se lee en `IC:local-license.ts:487`; sin él se usa la constante `DEFAULT_TENANT`, `:61`). Todas las instalaciones comparten el mismo `tenantId`: lo único que las distingue es `installationId` + `deviceHash`.
3. **No hay `kid`, serie ni caducidad en el payload v3.** La "caducidad" de la licencia es solo `supportUntil` (soporte, no caja). La rotación funciona probando todas las claves.
4. **El agujero del guardia de la clave de pruebas** (3.3).
5. **Revocación sin canal**: `revoked` solo llega si el cliente pega la licencia o si existe el servidor de renovación. Borrar `license.json` también borra el anti-reemplazo (límite ya admitido en `LICENCIA_LOCAL.md`).
6. **Dos casos bloquean ventas hoy**: `missing` (instalación sin licencia, `local-license.ts:299`) y `revoked` (`:311`) devuelven 423 en toda escritura, incluida la venta (`:568-577`). Esto contradice la regla "ventas nunca se bloquean, solo altas". Ver pregunta 2 y 3.
7. **Precios inconsistentes** entre tres fuentes (ver 2.6).

## 2. Diseño mínimo del emisor

Vive en la API de la plataforma (`PO`), detrás de `authorizePlatform`, solo con `PRODUCT_TENANCY=required`. **No toca ventas, caja ni tablas existentes.** Los clientes instalados NO son filas de `Tenant`: tienen su propio registro.

### 2.1 Formato de la licencia

**Decisión: no cambiar el formato v3 en esta fase.** El cliente ya lo valida y cambiarlo exige actualizar los equipos.

| Campo (firmado, orden fijo) | Regla |
|---|---|
| `version` | `3` |
| `tenantId` | UUID del cliente (ver 2.2: se debe provisionar de verdad) |
| `deviceHash` | 64 hex, el que muestra la pantalla Licencia de esa PC |
| `installationId` | el que muestra la pantalla |
| `issuedAt` | ISO UTC con milisegundos; estrictamente mayor al de la última emitida para esa instalación |
| `supportUntil` | solo soporte y actualizaciones; futura al emitir (`licencia-emitir.mjs:95`) |
| `limits` | `branches, boxes, users`, enteros 1..1000, guardados explícitos (no solo el nombre del plan) |
| `status` | `active` o `revoked` |
| `signature` | Ed25519 base64url (86 caracteres) |

- **Sobre (texto que se pega)**: `base64url(JSON{claims, signature})`, igual que `emitLicense` (`licencia-emitir.mjs:117-119`).
- **Identificador de clave**: se agrega `kid` como campo **fuera de `claims` y sin firmar**, solo como pista para auditoría. `validate` solo lee `claims` y `signature` (`local-license.ts:171, 179`), así que debería tolerarlo; **hay que probarlo antes de depender de ello**. Un `kid` firmado exige versión 4 y cambio de cliente: se deja para la fase de rotación si Marcos lo pide.
- **Huella de máquina**: se mantiene `nexora-device-v1|MachineGuid`. Debilidad conocida: si `MachineGuid` no se puede leer cae al nombre del equipo (`:84-86`), que es fácil de repetir; la clonación de disco copia el `MachineGuid`. Se mitiga con revocación y el aviso `fingerprintMismatch` (hoy no detecta clones en la misma máquina virtual).
- **Caducidad**: no se agrega. Pago único = vende para siempre (decisión de Marcos, 23-nov).

### 2.2 Flujos

| Operación | Quién | Qué hace el servidor |
|---|---|---|
| **Alta** | Operador en `/plataforma` → Licencias | Crea cliente; pide los 3 códigos del cliente (los copia de su pantalla Licencia); elige límites y `supportUntil` (por defecto +1 año); firma; guarda en `IssuedLicense`; muestra el texto para entregar |
| **Reemisión** | Operador | Misma licencia firmada otra vez (cambio de clave, texto perdido). Nuevo `issuedAt` |
| **Renovar soporte** | Operador tras confirmar el pago | Nueva licencia con `supportUntil` +1 año (desde el vencimiento si renovó a tiempo, desde hoy si tarde: regla de `renovarLicencia`, `licencia-emitir.mjs:221-240`) |
| **Aumentar cajas** | Operador tras confirmar el pago | Nueva licencia con `limits.boxes` mayor, mismo `supportUntil`, misma instalación y huella. El cliente la pega y reemplaza a la anterior (por `issuedAt`) |
| **Cambio de PC** | Operador | Revoca la licencia vieja (`revoked`) y emite otra con la nueva `deviceHash` |
| **Revocación** | Operador, con motivo obligatorio | Emite una licencia `revoked` con `issuedAt` mayor. Llega al cliente por pegado o por el endpoint de renovación (2.4) |

Notas: la revocación necesita una `supportUntil` futura (`:95`); se usa la última conocida. Una licencia con `supportUntil` anterior a `issuedAt` la rechaza el cliente (`local-license.ts:231`), por eso `reemitir` y `mejorar` con soporte vencido primero exigen renovar (así lo hace el CLI, `:258, :290`).

**Provisionar `tenantId`:** el servidor asigna un UUID por cliente y el instalador debe fijarlo (`PRODUCT_LOCAL_TENANT_ID`) y mostrarlo en `identity`. Mientras no se haga, "atada a la empresa" es nominal. Costo: el instalador del cliente se genera o configura con ese UUID.

### 2.3 Cómo se pega en Ajustes → Licencia

Sin cambios de pantalla: el cliente copia sus tres códigos (botón «Copiar datos», `LicenseSettings.tsx:115-125`), los envía a Norexos, y pega el texto recibido en el textarea y pulsa activar (`:135-145`) → `POST /api/local-license/activate`. El servidor no necesita internet hacia la PC.

### 2.4 Endpoint opcional para el cliente conectado

El cliente ya sabe llamar (`local-license.ts:402-424`): `POST` con `Bearer` por instalación y cuerpo `{installationId, tenantId, deviceHash}`. El servidor responde con la **última licencia emitida y vigente** para esa instalación (idéntica a la guardada: el cliente la rechazará con «más reciente» sin consecuencias, `main.ts:72-74` captura el error) o con la nueva. Así llegan solos las renovaciones, aumentos de cajas y revocaciones a equipos con internet. Es opcional: sin él todo funciona pegando.

### 2.5 Tablas nuevas (solo aditivas)

Migración con `CREATE TABLE IF NOT EXISTS`, sin FK a `Tenant`, sin tocar tablas existentes (mismo estilo de `PO:migrations/202610300002_*`). Verificar si el entorno exige RLS por empresa en tablas nuevas; no se comprobó.

| Tabla | Campos principales |
|---|---|
| `LicenseCustomer` | `id`, `tenantId` (UUID asignado), `name`, `contact`, `notes`, `createdAt` |
| `LicenseInstallation` | `id`, `customerId`, `installationId` único, `deviceHash`, `renewTokenHash` (sha256, nunca el token), `createdAt`, `lastSeenAt` |
| `IssuedLicense` | **solo inserción**: `id`, `installationId`, `kid`, `issuedAt`, `supportUntil`, `branches`, `boxes`, `users`, `status`, `operation` (`emision/renovacion/mejora/reemision/revocacion`), `operationId` único (idempotencia), `operator`, `reason`, `sha256` del texto entregado. No guarda el texto ni la clave |
| `LicenseSigningKey` | `kid`, `publicKeyPem`, `fingerprint`, `state` (`active/retired/compromised`), `createdAt`, `retiredAt`. Sin clave privada |

### 2.6 Endpoints (todos bajo `/platform`, token del operador)

| Método y ruta | Uso |
|---|---|
| `POST /platform/licenses/customers` | alta de cliente |
| `POST /platform/licenses` | emitir (cuerpo: 3 códigos, límites, `supportUntil`, `operationId`) |
| `POST /platform/licenses/:installationId/renew` | renovar soporte |
| `POST /platform/licenses/:installationId/upgrade` | aumentar límites (cajas) |
| `POST /platform/licenses/:installationId/reissue` | reemitir |
| `POST /platform/licenses/:installationId/revoke` | revocar, con motivo |
| `GET /platform/licenses` | listar, filtro por vencer en 30 días |
| `GET /platform/license-keys` | claves de confianza y su estado |
| `POST /license/renew` (fuera de `/platform`) | endpoint del cliente (2.4), token por instalación, con límite de intentos |

**Precios a decidir (afecta `upgrade`):** hay tres fuentes que no concuerdan. `docs/producto/PRECIOS_INSTALADO.md` (`IC`): variantes A/B, base 20.000, caja extra +2.500. `NC:docs/coordinacion/PRECIOS_INSTALADO_23NOV.md`: planes Autoservicio 22.500, Básico 36.000, Pro 72.000, Premium 126.000, renovación 3 mensualidades. Y el CLI: `PLANES` con cajas 1/2/6/20 (`licencia-emitir.mjs:48-53`). El servidor guarda **límites explícitos**, así cualquiera de las dos reglas funciona (plan o caja suelta); el precio no vive en el código.

## 3. Gestión de claves

### 3.1 Dónde vive la privada

- **Solo en el servidor**, en una variable de entorno secreta de Render (`LICENSE_SIGNING_KEY_<kid>`, PEM Ed25519), nunca en el repositorio, el instalador ni el chat. `IC:docs/producto/LICENCIA_LOCAL.md` ya exige que la privada no salga de la nube.
- **Cambio de modelo de confianza:** hoy la privada está en el equipo de quien emite. Con el servidor, quien tenga el token del operador, el panel de Render o comprometa la API puede emitir licencias. Por eso: auditoría obligatoria (`IssuedLicense`), límite de intentos, y el token del operador con rotación (`_NEXT`, ya existe). Alternativa más aislada: un servicio Render separado y mínimo solo para firmar; se recomienda si Marcos acepta el costo.
- Respaldo cifrado de la privada fuera de Render, en poder de Marcos.

### 3.2 Rotación (kid y periodo de gracia)

Reutiliza el mecanismo que ya funciona (`LICENCIA_LOCAL.md`, «Rotar la clave de emisión»):

1. Generar `kid` nuevo; registrarlo en `LicenseSigningKey` como `active`; la privada nueva a Render.
2. **Fase 1**: construir y publicar el instalador con las dos públicas (`NEXORA_LICENSE_PUBLIC_KEY`, varios bloques PEM). Esperar a que los equipos estén en esa versión.
3. **Fase 2**: el servidor firma con la nueva. La anterior pasa a `retired` (sigue aceptada por los clientes durante la gracia).
4. **Reemisión masiva** desde el panel (`reissue`), cliente por cliente, y verificar con `GET /platform/licenses` que ninguno conserve el `kid` viejo.
5. **Fase 3**: retirar la clave vieja del instalador solo con todo reemitido. Un equipo sin reemitir queda en solo lectura (o sin altas, según pregunta 3).
6. Si la privada se filtró: la fase 3 es urgente (marcar `compromised`), con el costo de dejar en solo lectura a quien no recibió la nueva licencia.

Periodo de gracia sugerido: 90 días entre fase 2 y fase 3 salvo compromiso.

### 3.3 Rechazo de la clave de pruebas en el instalador final

**Hallazgo.** `rejectsTestKey` devuelve `false` si `CI=true` (`license-key-guard.mjs:11-13`), y GitHub Actions siempre fija `CI=true`. Además `ci.yml:232` llama a `build.ps1` sin `-ProductoLocal`, así que el CI **nunca** construye la edición local ni ejecuta el guardia; ningún paso del CI define `NEXORA_LICENSE_PUBLIC_KEY`. Un instalado final construido en CI con la clave de pruebas pasaría. La prueba existente (`IC:tests/product-local-license.test.ts:399-404`) solo comprueba la función y que `build.ps1` nombre el archivo.

**Comprobación propuesta (independiente de `CI`):**

| Control | Cómo |
|---|---|
| Lista blanca de huellas de claves de producción | Archivo versionado `instalador/license-keys.json` con **huellas** (públicas) de las claves válidas, tomadas de `LicenseSigningKey` |
| En `build.ps1 -ProductoLocal` | Falla si alguna clave del PEM no está en la lista blanca **o** es la de pruebas, sin mirar `CI` |
| Verificación del artefacto | Paso posterior al build que lee `runtime\license-public-key.pem` del payload (o del `.exe` extraído) y repite la comprobación |
| Job de release en CI | Job nuevo `-ProductoLocal` con la pública de producción como secreto de entorno protegido; falla si el PEM es el de pruebas. Un test negativo construye con la clave de pruebas y exige fallo |
| Escaneo de secretos | Que el CI falle si aparece `BEGIN PRIVATE KEY` real fuera de `tests/` |

## 4. Amenazas y mitigaciones

| Amenaza | Qué pasa hoy | Mitigación propuesta |
|---|---|---|
| Copiar la licencia a otra PC | La firma vale pero la huella no: `fingerprintMismatch`; ventas siguen, altas bloqueadas (`LICENSE_DEVICE_MISMATCH`); `activate` rechaza licencias de otro equipo (`local-license.ts:225`) | Mantener. El servidor registra `deviceHash` por instalación y avisa si dos tokens de renovación llegan de huellas distintas |
| Clonar el disco entero | Copia el `MachineGuid`: no se detecta | Revocación; el renew conectado detecta dos instalaciones con el mismo `installationId` y huellas o IP distintas. Riesgo aceptado en `LICENCIA_LOCAL.md` |
| Reloj atrasado | v3 no depende del reloj para vender (`:302`); solo cambia el estado del soporte | Sin cambio. Atrasar el reloj solo oculta que el soporte venció |
| Replay de una licencia vieja (por ejemplo, la de más cajas tras bajar) | Rechazada por `issuedAt` no mayor (`:256`) | Mantener. Borrar `license.json` elimina esta protección (límite admitido en `LICENCIA_LOCAL.md`); el servidor lleva el historial y el endpoint de renovación devuelve siempre la última |
| Replay de una licencia vieja tras revocar | Una `active` anterior sigue aceptada si el cliente nunca recibió la `revoked` | Endpoint de renovación (2.4) y, si hay internet, la revocada llega sola |
| Filtración de la clave privada | Hoy: solo el equipo de quien emite | Rotación de 3.2 con `compromised`; auditoría de `IssuedLicense` para distinguir lo legítimo; alerta si se firma fuera del panel |
| Abuso del token del operador o de Render | No aplica hoy (no hay servidor) | Token con rotación `_NEXT`, límite de intentos (`platform.ts:62-77`), `operationId` idempotente, registro de operador, doble confirmación para `revoke` |
| Robo del token de renovación de una instalación | No aplica | Solo se guarda su sha256; el token solo devuelve la licencia de esa instalación y huella |
| Instalación sin licencia (nueva) | Solo lectura (`missing`) | Ver pregunta 2 |

### Sin internet

| Situación | Resultado hoy (v3) |
|---|---|
| Licencia v3 `active` válida | Escritura siempre, sin internet, aunque el soporte venza |
| Soporte vencido | Sigue vendiendo; estado `expired` solo informativo |
| Sin licencia (instalación nueva) | Solo lectura; **bloquea ventas** hasta pegar la licencia (`:299, :568-577`) |
| Licencia `revoked` | Solo lectura; **bloquea ventas** (`:311`) |
| Licencia de otra PC | Vende; no deja altas |
| Aumentar cajas sin internet | Se pega la licencia nueva; no se necesita conexión |

La regla "ventas nunca se bloquean, solo altas" **no se cumple hoy** en los dos casos en negrita. Hay que decidir, no asumir (preguntas 2 y 3).

## 5. Pruebas y orden de construcción

### 5.1 Pruebas necesarias

| Área | Prueba |
|---|---|
| Paridad | El payload que firma el servidor es byte a byte el de `licensePayload` y el del CLI; una licencia emitida por el servidor la acepta `LocalLicense` real |
| Idempotencia | Mismo `operationId` no duplica ni cambia `issuedAt` |
| Orden | `issuedAt` siempre mayor al anterior por instalación (reloj del servidor, mismo milisegundo) |
| Rotación | Con dos claves de confianza, licencias de ambas se aceptan; con solo la nueva, la vieja falla |
| `kid` sin firmar | `validate` tolera el campo extra |
| Revocación | Una `revoked` más nueva reemplaza a la `active` en el cliente |
| Aumentar cajas | Licencia nueva con `boxes` mayor permite aprobar otra caja y nunca bloquea una venta |
| Seguridad | Sin token del operador: 401/404; 6 intentos fallidos: 429; el token de renovación de una instalación no devuelve otra |
| Migración | Aditiva, repetible, sin cambios en tablas existentes |
| Clave de pruebas | Los controles de 3.3, incluido el negativo con `CI=true` |
| Windows real | Pegar en Ajustes → Licencia en Windows 10 y 11 limpios, caso sin internet |

### 5.2 Orden de construcción (6 pasos)

| # | Paso | Agentes |
|---|---|---|
| 1 | Migración aditiva y modelos (`LicenseCustomer/Installation/IssuedLicense/LicenseSigningKey`), cargador de claves por `kid` desde el entorno | 1 |
| 2 | Servicio de emisión (firma, paridad con `licensePayload`, idempotencia, renovar/mejorar/reemitir/revocar) y endpoints `/platform/licenses*` con pruebas | 1 |
| 3 | Panel `/plataforma` → Licencias (alta, lista, por vencer, texto para copiar). Reutiliza el diseño del panel existente | 1 a 2 (uno UI, otro diseño) |
| 4 | Endpoint del cliente `POST /license/renew` y token por instalación; provisionar `PRODUCT_LOCAL_TENANT_ID` en el instalador | 1 |
| 5 | Guardia de CI de 3.3 (lista blanca, verificación del artefacto, job de release) y guía de rotación | 1 |
| 6 | Prueba de extremo a extremo en Windows 10/11 limpios: alta, pegar, aumentar cajas, revocar, rotar clave | 1 más Marcos o Claude PC |

Total estimado: 6 a 7 agentes; los pasos 3, 4 y 5 pueden ir en paralelo cuando el 2 esté en `main`.

## 6. Preguntas abiertas para Marcos

1. ¿Qué regla de precio se aplica al aumentar cajas: caja suelta +2.500 (variantes A/B) o diferencia de plan (`PRECIOS_INSTALADO_23NOV`)? Y, ¿A o B?
2. ¿Una instalación nueva sin licencia puede vender unos días de gracia (por ejemplo 14), aun siendo un control débil, o se mantiene solo lectura hasta pegar la licencia?
3. ¿Una licencia revocada (fraude, equipo clonado) debe poder vender o solo bloquear altas? Hoy bloquea todo.
4. ¿La clave privada vive en la misma API de la plataforma o en un servicio Render aparte, solo de firma?
5. ¿Se aprovisiona un `tenantId` real por cliente (requiere cambiar el instalador) o se acepta que la licencia se ate solo a instalación y equipo?
6. ¿Precio y regla del soporte tras el primer año (3 mensualidades) y quién confirma el pago antes de emitir la renovación?
