# Provisión de la licencia en línea desde el instalador

Qué entrega el instalador del producto local (Nexora POS Local) para que la prueba de 7 días y la renovación de la licencia funcionen contra el servidor central, y quién aporta cada dato. Aplica solo al perfil local (`build.ps1 -ProductoLocal`); el instalador de la tienda no recibe nada de esto.

**Estado de la verificación:** lo escrito aquí se comprobó con pruebas de texto sobre los scripts generados (`node --test instalador/tests/product-local-profile.test.mjs`, `node instalador/tests/validar.mjs`). Los `.ps1` y el `.nsi` **no se han ejecutado ni compilado** (no hay PowerShell ni NSIS en el CI Linux): falta una pasada real en Windows antes de entregar a un cliente (ver «Pendiente»).

## Variables que escribe el instalador en el `.env`

| Variable | De dónde sale | Si falta |
| --- | --- | --- |
| `PRODUCT_LOCAL_LICENSE_RENEW_URL` | `<URL central>/api/license/renew` | no se escribe |
| `PRODUCT_LOCAL_LICENSE_TRIAL_URL` | `<URL central>/api/license/trial` | no se escribe |
| `PRODUCT_LOCAL_LICENSE_RENEW_TOKEN` | clave `RenewToken` de `[License]` en el `/ANSWER` | no se escribe (se conserva la anterior si ya existía) |
| `PRODUCT_LOCAL_TENANT_ID` | clave `TenantId` de `[License]` en el `/ANSWER` | no se escribe (se conserva la anterior si ya existía) |

Reglas: una línea solo se escribe si tiene valor; al actualizar, lo que ya estaba en el `.env` se conserva (antes `PRODUCT_LOCAL_LICENSE_TRIAL_URL` se perdía al reescribir el archivo). El `.env` (de la instalación y el de trabajo del servicio) se protege con `Protect-FitStoreFile`, igual que los demás secretos.

## 1. URL del servidor central

- Valor por defecto versionado: `instalador/config/licencia-central.json`, clave `baseUrl` = **origen sin `/api`** (por ejemplo `https://licencias.ejemplo.com`). El instalador agrega `/api/license/renew` y `/api/license/trial`.
- Hoy vale `https://CENTRAL_PENDIENTE.invalid`. Mientras el host termine en `.invalid` el instalador **no escribe ninguna de las dos URLs** y el producto funciona local como hasta ahora (la prueba vive en el archivo y la base local). `build.ps1 -ProductoLocal` lo avisa con una advertencia.
- **El dueño debe fijar la URL real** en ese archivo (cambio versionado, sin secretos) antes de compilar el instalador que se entregue.
- Sobreescritura por instalación, solo `https` (sin usuario, parámetros, espacios ni comillas):
  - línea de comandos del instalador: `<instalador-local>.exe /LICENSE_CENTRAL_URL=https://central.cliente.example`
  - o clave `CentralUrl` en `[License]` del `/ANSWER` (el parámetro de línea de comandos gana).
  - Si no empieza con `https://` el instalador sale con código **5** sin tocar nada (NSIS); `Install-FitStore.ps1` la vuelve a validar y falla antes de instalar runtimes o cambiar permisos.
- Precedencia de las URLs: sobreescritura > archivo de configuración (no marcador) > valor ya existente en el `.env`.

## 2. RenewToken y TenantId

1. **Quién los obtiene:** el operador, en `/plataforma`, al **emitir** la licencia de la instalación. El panel muestra **una sola vez** la credencial de renovación (`renewToken`, 64 caracteres hexadecimales; el servidor solo guarda su hash) y el código de empresa del cliente (`customerTenantId`, UUID, visible en la ficha del cliente). Si se perdió, el operador genera otra con la ruta `POST /platform/licenses/:installationId/renew-token` (el panel todavía no tiene botón para eso); la anterior deja de valer.
2. **Cómo se pasan al instalador:** archivo `/ANSWER` en formato INI con una sección nueva:

   ```ini
   [License]
   RenewToken=<64 hex del panel>
   TenantId=<UUID de la empresa del cliente>
   ```

   Se usa con `<instalador-local>.exe /ANSWER=C:\ruta\respuesta.ini` (también en una actualización, para provisionar una instalación ya existente). El archivo de respuestas debe estar en una carpeta privada y borrarse después; contiene el secreto.
3. **Qué hace con ellos:** NSIS los lee, los copia al archivo temporal protegido (icacls SYSTEM y Administradores) que ya usa para la contraseña del dueño, PowerShell los valida (RenewToken: 32 a 512 caracteres `A-Za-z0-9._~+/=-`; TenantId: UUID; un valor mal formado corta la instalación antes de tocar el sistema, sin repetir el valor en el mensaje), los escribe en el `.env` y se borra el archivo temporal. **No** van a `state.json`, `secrets.json`, la línea de comandos de PowerShell ni el log (el log solo dice qué falta, sin valores).
4. El token y el código de empresa son del cliente: la licencia queda atada a la instalación, el equipo y esa empresa (`POST /api/license/renew` exige que coincidan los tres).

## 3. Qué pasa si faltan

| Falta | Efecto |
| --- | --- |
| URL central (marcador) | todo local: la prueba corre sin registro central y la licencia se instala a mano; el log dice «Sin servidor central…» |
| `RenewToken` (con URL) | la prueba se registra en el central; la renovación en línea no funciona (la API local responde «Falta la credencial de renovación local»); aviso en el log |
| `TenantId` (con token) | la instalación usa la empresa demo y el central rechaza la renovación (401); aviso en el log |
| ambos en una reinstalación o actualización | se conservan los del `.env` anterior |

Nunca se bloquean ventas ni se revoca nada por falta de red o de credencial: sin conexión se conserva la última licencia firmada.

## Alcance y límites

- El lanzador silencioso (`lanzar-instalacion-silenciosa.ps1`) genera su propio `/ANSWER` solo con `[Setup]`: con él se usa la URL del archivo de configuración y no se provisiona token ni empresa. Para instalaciones silenciosas con credencial, ejecute el `.exe` con `/S /ANSWER=` propio (con `[Setup]` y `[License]`) o agregue las dos claves en un cambio aparte.
- `PRODUCT_LOCAL_LICENSE_TRIAL_URL` explícita tiene prioridad sobre la derivada de renovación en la API (`trialUrlFromRenew`); el instalador escribe las dos con la misma base.

## Pendiente (decisiones del dueño)

1. Fijar la URL real en `instalador/config/licencia-central.json` (hoy marcador).
2. Probar una instalación y una actualización reales en Windows con y sin `[License]`, con y sin `/LICENSE_CENTRAL_URL=`.
3. Decidir cómo viaja el `RenewToken` hasta quien instala (entrega por el operador; hoy es manual).
4. Si se quiere provisionar con el lanzador silencioso, ampliar su `[License]`.
