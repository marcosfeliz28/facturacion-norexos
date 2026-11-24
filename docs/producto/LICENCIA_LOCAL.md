# PC-19 · Licencia de Nexora POS Local

El perfil `pnpm instalador:producto-local` arranca la API con `PRODUCT_LOCAL_LICENSE=required` y construye la web con `VITE_PRODUCT_LOCAL_LICENSE=required`. La compilación exige `NEXORA_LICENSE_PUBLIC_KEY`, una clave pública Ed25519 PEM (puede tener `\n` literales). La clave de prueba del CI nunca se publica como instalador. La nube SaaS no configura estos interruptores.

## Configuración local

La API acepta varias claves públicas de confianza: basta con poner varios bloques PEM seguidos en la misma variable. Así se puede rotar la clave de emisión sin dejar equipos en solo lectura; el procedimiento está en «Rotar la clave de emisión» más abajo.

- `PRODUCT_LOCAL_INSTALLATION_ID`: identificador persistente y único de esta instalación.
- `PRODUCT_LOCAL_LICENSE_DIR`: directorio persistente bajo ProgramData, accesible solo para la cuenta del servicio y administradores. Debe sobrevivir a las actualizaciones.
- `PRODUCT_LOCAL_LICENSE_PUBLIC_KEY`: clave pública Ed25519 SPKI PEM de la autoridad de licencias. Puede contener `\\n` literales en la variable de entorno.
- `PRODUCT_LOCAL_LICENSE_RENEW_URL`: URL HTTPS del servicio de licencias de Nexora.
- `PRODUCT_LOCAL_LICENSE_RENEW_TOKEN`: credencial del equipo para ese servicio. Se configura fuera del repositorio y nunca se registra en logs.

La clave privada Ed25519 pertenece exclusivamente al servicio de licencias de la nube; no debe llegar al instalador, al equipo ni al repositorio. La nube debe autenticar la credencial, asociarla con `installationId` y con la empresa, consultar el estado de pago y responder con `{ claims, signature }`. `claims` contiene `version: 2`, `tenantId` (empresa), `deviceHash` (SHA-256 de `nexora-device-v1|<MachineGuid de Windows>`, o del nombre del equipo si no se puede leer), `installationId`, `issuedAt`, `expiresAt` y `status` (`active` o `unpaid`); la renovación envía `installationId`, `tenantId` y `deviceHash`. Firma los bytes UTF-8 de `JSON.stringify(["nexora-local-license", version, tenantId, deviceHash, installationId, issuedAt, expiresAt, status])` con Ed25519 y codifica la firma como base64url. `expiresAt` debe ser posterior a `issuedAt` y separarse por un máximo de siete días. Los tiempos usan ISO UTC con milisegundos. Cada respuesta aceptada debe tener `issuedAt` posterior a la anterior.

La API intenta renovar al arrancar y cada hora. Cuando no hay internet conserva la última licencia firmada hasta su vencimiento. Si la nube informa impago, debe emitir una licencia firmada `unpaid`; la API pasa a solo lectura de inmediato. Al vencer o detectar un reloj atrasado más de cinco minutos también bloquea escrituras. No altera la base de datos para imponer el bloqueo. La cola del navegador consulta la API local antes de guardar cada venta; la API vuelve a comprobar la fecha de captura al sincronizar. Si una venta del lote quedó fuera de la vigencia, la API responde por venta: esa pasa a revisión (`conflict`) y las demás se reintentan (`retry`); no se bloquea el lote. Las licencias se conservan 90 días después de vencer (no por cantidad). Una licencia firmada más nueva repara un reloj que estuvo adelantado. Con la licencia en solo lectura la retención no borra nada.

`GET /api/local-license/status` expone solo modo, motivo y vencimiento. El historial firmado y la marca del reloj se guardan en el directorio persistente. Una persona con control administrativo del sistema operativo puede modificar ambos archivos o el ejecutable: esta política protege la operación normal y errores de reloj, pero no pretende resistir la manipulación de un administrador local. No usar datos reales ni claves privadas en pruebas.

El instalador crea un `installationId` aleatorio persistente en `state.json` y un directorio de licencia privado bajo ProgramData con escritura solo para la cuenta de la API y administradores. La clave pública se copia al paquete; la privada nunca sale de la nube. Hasta aprovisionar `PRODUCT_LOCAL_LICENSE_RENEW_URL`, la credencial de renovación y una licencia firmada, la API funciona en **solo lectura** y se puede comprobar su salud, pero no vender.

**Pendiente para distribuir:** la nube debe publicar el servicio de emisión autenticado, aprovisionar la credencial por instalación y probar una renovación real, impago y reloj atrasado en Windows. No se entrega como producto vendible antes de eso.

## Verificación de esta rama

La regresión se ejecutó antes de crear `apps/api/src/local-license.ts`: Vitest falló al resolver ese módulo. Tras la implementación, los 9 casos focales pasan (firma, vinculación con instalación, vencimiento, renovación, reloj, impago, rutas HTTP y cola offline). La primera corrida de `pnpm check` superó tipos y lint, pero una prueba preexistente de rate limiting con Nest agotó su timeout de 60 segundos bajo carga de varios worktrees; se detuvo la corrida completa y se verificaron por separado los componentes modificados.

## Licencia de pago único (versión 3) · decisión de Marcos, 23-nov-2026

**Modelo:** el cliente paga **una vez** y el sistema vende para siempre en ese equipo, **sin internet**. Lo que vence al año es el **soporte y las actualizaciones** (`supportUntil`), nunca la caja. Si el cliente no renueva, sigue vendiendo.

- **Claims (versión 3):** `tenantId`, `deviceHash`, `installationId`, `issuedAt`, `supportUntil`, `limits {branches, boxes, users}` (enteros de 1 a 1000) y `status` (`active` o `revoked`). Firma Ed25519 sobre `JSON.stringify(["nexora-local-license", 3, tenantId, deviceHash, installationId, issuedAt, supportUntil, branches, boxes, users, status])`.
- **Estado:** válida y `active` ⇒ **escritura siempre**, aunque el reloj esté atrasado o el soporte venza. `support`: `active`, `expiring` (faltan 30 días o menos) o `expired`. `revoked` ⇒ solo lectura (`reason: "revoked"`).
- **Reemplaza** al historial semanal (versión 2). Una licencia semanal no se acepta sobre una de pago único. Una licencia más vieja que la última tampoco.
- **Activación sin internet:** `POST /api/local-license/activate` con `{ "license": "<texto>" }` (JSON o base64url). Funciona también en solo lectura: solo acepta lo firmado para **esta instalación, este equipo y esta empresa**.
- **Datos que el cliente entrega para pedirla** (no son secretos): `GET /api/local-license/identity` → `installationId`, `tenantId`, `deviceHash`.

### Cómo emite Norexos una licencia

La clave privada Ed25519 vive solo en el equipo de quien emite, fuera del repositorio. Con los tres datos del cliente:

```
node instalador/tools/licencia-emitir.mjs --key RUTA/privada.pem \
  --installation <installationId> --tenant <tenantId> --device <deviceHash> \
  --branches 1 --boxes 3 --users 10 --support-until 2027-11-23
```

El resultado es un texto largo que el cliente pega en la pantalla de activación. Para anular una licencia (fraude, equipo clonado) se emite otra más nueva con `--revoked`; el equipo la aplica la próxima vez que la reciba. Renovar el soporte es emitir otra con una `supportUntil` mayor.

### Límites que cumple la API (licencia de pago único)

- Solo frenan altas nuevas, con 409 y código `LICENSE_LIMIT`: crear o reactivar un usuario activo (`users`), aprobar un equipo nuevo como caja (`boxes`) y crear una sucursal (`branches`). La sucursal principal cuenta. Una sucursal ya existente no cuenta como alta.
- Nunca frenan vender, cobrar, cerrar caja ni la sincronización de ventas, aunque el uso ya supere el límite o el soporte haya vencido.
- Sin licencia v3 (nube, v2 o ninguna) no cambia nada.
- `GET /api/local-license/usage` devuelve `limits` (o `null`) y `usage` (`users`, `boxes`, `branches`) para la pantalla. `GET /api/local-license/status` ya trae los límites.

### Registro de licencias emitidas

Cada licencia que firma el emisor se anota en `licencias-emitidas.jsonl`. La ruta sale de `--registro` o de `NEXORA_LICENCIAS_REGISTRO`; por defecto es el archivo de la carpeta desde la que se ejecuta. Está en `.gitignore`: no se versiona. Si no se puede anotar, no se entrega la licencia.

Cada línea guarda: `fecha`, `operacion` (`emision`, `renovacion`, `mejora` o `reemision`), `cliente`, `plan`, `limites`, `supportUntil`, `installationId`, `tenantId`, `deviceHash`, `licenciaId` (primeros 16 caracteres de la huella), `huella` (sha256 del texto entregado: sirve para confirmar que el cliente pegó el mismo), `estado` (`activa` o `revocada`) y `claveEmisora` (huella de la clave pública que firmó). **No guarda la clave privada ni el texto de la licencia.**

Planes (sucursales · cajas · usuarios): `autoservicio` 1·1·2, `basico` 1·2·3, `pro` 2·6·10, `premium` 5·20·30. Los precios están en `docs/coordinacion/PRECIOS_INSTALADO_23NOV.md`, no en la herramienta.

| Orden | Qué hace |
|---|---|
| `emitir --cliente "Nombre" --plan pro ...` | Licencia nueva. `--cliente` es obligatorio. Sin `--plan` se usan `--branches`, `--boxes` y `--users`. |
| `listar [--cliente texto] [--por-vencer]` | Una fila por equipo (su última licencia). `--por-vencer` muestra los soportes que vencen en 30 días y los ya vencidos. |
| `renovar --installation ID` | Un año más de soporte. Si llega antes del vencimiento, cuenta desde esa fecha; si llega tarde, desde hoy. Conserva plan y límites. |
| `mejorar --installation ID --plan premium` | Cambia el plan con sus límites y conserva `supportUntil`. Requiere soporte vigente. |
| `reemitir --installation ID` | Misma licencia (plan, límites y soporte) firmada con la clave que se use. Sirve para rotar la clave. Requiere soporte vigente. |

Todas las órdenes que firman piden `--key RUTA/privada.pem`. Las que leen el registro (`renovar`, `mejorar`, `reemitir`) usan la última licencia del equipo; si fue revocada, hay que emitir una nueva.

### Rotar la clave de emisión sin invalidar licencias

Cada instalación solo acepta licencias firmadas por las claves públicas de su paquete. Si se cambia la clave de golpe, los equipos con licencia de la clave anterior quedan en solo lectura. Por eso la rotación tiene fases.

1. **Generar el par nuevo** en el equipo de emisión, fuera del repositorio. La privada va con respaldo cifrado y nunca por chat:
   ```
   openssl genpkey -algorithm ed25519 -out RUTA/nueva-privada.pem
   openssl pkey -in RUTA/nueva-privada.pem -pubout -out RUTA/nueva-publica.pem
   ```
2. **Fase 1: confiar en las dos claves.** Construir el instalador y la API con la clave pública actual seguida de la nueva, en `NEXORA_LICENSE_PUBLIC_KEY` (compilación) y en `PRODUCT_LOCAL_LICENSE_PUBLIC_KEY` (variable, con `\n` literales). La emisión sigue con la clave actual. Publicar y esperar a que cada equipo esté en esa versión (pantalla «Licencia» o `GET /api/local-license/status`). Para el cliente no cambia nada.
3. **Fase 2: emitir con la clave nueva.** Usar `--key RUTA/nueva-privada.pem` en `emitir`, `renovar`, `mejorar` y `reemitir`. Las licencias de la clave anterior siguen aceptadas. Comprobar con `listar`, en la columna `clave`.
4. **Reemitir a los equipos que aún tienen la clave anterior.** `reemitir --installation ID --key RUTA/nueva-privada.pem`, equipo por equipo. Conserva plan y soporte. Un equipo con soporte vencido primero se renueva (`renovar`) y después se reemite. No se puede reemitir con soporte vencido sin renovar, porque la API rechaza una licencia cuyo `supportUntil` es anterior a su `issuedAt`. Verificar que `listar` muestre la clave nueva en todos los equipos.
5. **Fase 3 (solo si hace falta): retirar la clave anterior.** Publicar una versión que solo confíe en la nueva. Hacerlo únicamente cuando el paso 4 esté completo: un equipo que aún tenga una licencia de la clave anterior quedaría en solo lectura. Si no hay sospecha de que la clave anterior se filtró, conviene dejar ambas: no hay prisa. Si se filtró, la fase 3 es urgente y cualquier equipo sin reemitir queda en solo lectura: decisión de la dueña.

### Pendiente de esta versión (no se vende el instalado hasta cerrarlo)

1. Pantalla «Licencia»: hecha en versión funcional; el diseño visual lo hace ChatGPT.
2. ~~Que la API cumpla los límites~~ Hecho (altas nuevas; nunca frena vender). ~~Registro de licencias y rotación de clave~~ Hecho. Falta que el registro esté en un respaldo fuera de la PC.
3. Cada equipo se identifica por `MachineGuid`; clonar la imagen de la máquina lo copia. Es un riesgo conocido, mitigable con revocación.
4. Respaldo diario fuera de la PC con alerta a las 48 h, firma del instalador y pruebas en Windows 10 y 11 limpios.

## Clonación de disco

Si copian el disco a otra PC, la licencia de pago único trae la huella (`deviceHash`) del equipo original. En la PC nueva la firma sigue siendo válida, pero la huella no coincide: el estado sale con `fingerprintMismatch: true` (en `GET /api/local-license/usage` y `GET /api/local-license/status`) y el aviso «Esta licencia es de otro equipo».

- **Ventas, cobro y cierre de caja siguen funcionando** (modo escritura). Nunca se bloquean por la huella.
- **Las altas se bloquean** (usuarios, cajas, sucursales) con error 409 `LICENSE_DEVICE_MISMATCH` hasta tener una licencia emitida para este equipo.
- No se puede activar en la copia una licencia de otro equipo (`activate` la rechaza).
- Una licencia de pago único alterada en disco sigue siendo inválida (la firma no cuadra).
- La licencia por suscripción (versión 2) mantiene su regla anterior: en otro equipo queda en solo lectura.
- Para regularizar: emitir la licencia del equipo nuevo con `emitir --device HASH` (el HASH sale de la pantalla «Licencia» de esa PC).
- El registro `licencias-emitidas.jsonl` se respalda con `licencia-emitir.mjs respaldar-registro <carpeta>` (copia con fecha y hora en el nombre, verificada por sha256).
