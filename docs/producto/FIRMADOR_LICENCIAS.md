# Firmador de licencias (servicio aparte)

Construye el punto 5 de `LICENCIAS_PASOS_2_A_4.md` y la decisión 4 de `DECISIONES_LICENCIAS_28NOV.md`: la clave privada de firma vive en un servicio propio, separado de la API. Solo código, pruebas y archivos de despliegue: **no se desplegó nada ni se creó ningún servicio en Render**.

- Código: `apps/license-signer` (Node/TypeScript, solo `node:http` y `node:crypto`, sin dependencias de ejecución).
- Cliente en la API: `HttpLicenseSigner` en `apps/api/src/license-signer.ts`.
- Despliegue: `deploy/render/Dockerfile.license-signer` y el fragmento `deploy/render/license-signer.render.yaml` (no es un blueprint que Render lea solo).
- Pruebas: `tests/firmador-licencias.test.ts`.

## Contrato HTTP
Todas las respuestas son JSON con `cache-control: no-store`.

| Ruta | Auth | Respuesta |
|---|---|---|
| `GET /health` | no | `200 {"ok":true}` |
| `GET /public-key` | no | `200 {"kid","publicKeyPem","fingerprint"}`. Solo material público; la huella es el sha256 (hex) del SPKI DER, la misma de `license-trusted-keys.json`. |
| `POST /sign` | `Authorization: Bearer <LICENSE_SIGNER_TOKEN>` | cuerpo `{"payload":"<texto>"}` (`application/json`, exactamente esa clave, máx. 2 KB). `200 {"kid","signature"}` con la firma Ed25519 en base64url (86 caracteres) sobre los bytes UTF-8 del payload. |

Errores de `/sign`: `400` cuerpo no JSON o con claves distintas de `payload`; `401` token ausente o malo; `413` cuerpo grande; `415` sin `application/json`; `422` payload que no es una licencia v3 canónica; `429` límite de tasa; `405`/`404` método o ruta desconocidos; `500` interno. Los mensajes son fijos y no repiten lo recibido.

### Qué firma (y qué no)
El payload debe ser **exactamente** lo que produce `licensePayload` del cliente para una licencia v3: el arreglo JSON de 11 elementos `["nexora-local-license",3,tenantId,deviceHash,installationId,issuedAt,supportUntil,branches,boxes,users,status]`, sin espacios y con la serialización canónica (se compara byte a byte con `JSON.stringify` del arreglo ya leído). Reglas: `tenantId` con forma UUID; `deviceHash` 64 hex en minúscula; `installationId` `[A-Za-z0-9._:-]{1,200}`; fechas ISO con milisegundos y `Z`; `supportUntil > issuedAt` y a lo sumo 10 años después; `issuedAt` no más de 5 minutos en el futuro; límites enteros entre 1 y 1000; `status` `active` o `revoked`. Versión 2 y cualquier otro texto se rechazan (422). Máximo 1024 bytes.

### Autenticación y tasa
- Token compartido con la API, de al menos 32 caracteres. La comparación es en tiempo constante (se comparan los sha256 de ambos lados con `timingSafeEqual`) y se hace **antes** de leer el cuerpo.
- Límite global de firmas por minuto (`LICENSE_SIGNER_RATE_PER_MINUTE`, por defecto 120; todo llega desde la API y `/license/renew` vuelve a firmar en cada renovación) y, aparte, 10 intentos con token malo por minuto y por dirección: pasados, el intento malo responde 429. El token se comprueba primero, así que un token válido NO se bloquea por fallos previos de esa dirección (los fallos siguen contando).
- Tope de emisión por cliente: `LICENSE_SIGNER_MAX_PER_TENANT_PER_DAY` (por defecto 50) licencias **distintas** por `tenantId` del payload y por ventana de 24 h; pasado, 429. Volver a firmar el mismo payload (renovación del cliente, la firma es determinista) no consume cupo. Solo se registra un contador (`tope-por-tenant alcanzado contador=N`), nunca el tenant ni el payload. Es en memoria y se reinicia al reiniciar el servicio.
- Tiempos HTTP: `headersTimeout` 10 s, `requestTimeout` 15 s, `keepAliveTimeout` 5 s.
- Límite de ventana fija en memoria de un solo proceso (hay una sola instancia).
- Registro: solo `MÉTODO ruta estado duración`. Nunca el payload, el token, la semilla ni la clave; los errores internos se registran sin detalle.

## Variables
Firmador (servicio privado):

| Variable | Obligatoria | Descripción |
|---|---|---|
| `LICENSE_SIGNING_SEED` | sí | Semilla de 32 bytes en base64. Si falta o no mide 32 bytes, el proceso termina con error y no escucha. |
| `LICENSE_SIGNING_KID` | sí | Identificador de la clave (`[A-Za-z0-9][A-Za-z0-9_.-]{0,63}`), p. ej. `prod-2026-1`. |
| `LICENSE_SIGNER_TOKEN` | sí | Token Bearer compartido con la API (mín. 32 caracteres). |
| `LICENSE_SIGNER_RATE_PER_MINUTE` | no | Entero 1 a 10000, por defecto 120. |
| `LICENSE_SIGNER_MAX_PER_TENANT_PER_DAY` | no | Entero 1 a 100000, por defecto 50. Licencias distintas por cliente y por día. |
| `PORT` | no | Por defecto 10000. |

API (`nexora-saas-api`):

| Variable | Descripción |
|---|---|
| `LICENSE_SIGNER_URL` | Dirección privada del firmador. Acepta `http://host:puerto` o solo `host:puerto` (lo que entrega `fromService … hostport`; se asume `http`). Sin credenciales ni parámetros. |
| `LICENSE_SIGNER_TOKEN` | El mismo valor del firmador. |
| `LICENSE_TRUSTED_PUBLIC_KEYS` | JSON `{"<kid>":"<PEM pública>"}` (ya existía, paso 1). |

Con solo una de `LICENSE_SIGNER_URL`/`LICENSE_SIGNER_TOKEN` (o ninguna) la API sigue respondiendo 503 y no emite nada. Una URL inválida no tumba la API: deja la firma desactivada y escribe un aviso fijo.

## Clave privada: diseño y riesgo
- El firmador deriva la clave Ed25519 de la semilla de `LICENSE_SIGNING_SEED` (PKCS8 con la semilla de 32 bytes). La misma semilla da siempre la misma clave pública. La privada vive solo en la memoria del proceso: no se escribe en disco, ni en el repo, ni en registros, y no hay ruta que la devuelva.
- En Render la variable usa `generateValue: true`: nadie la escribe ni la copia. **Quien tenga acceso al servicio en el panel de Render sí puede ver el valor de la semilla** (es una variable de entorno); la protección es el acceso al panel, no el secreto de Render.
- **Riesgo principal: no hay respaldo de la semilla.** Si se borra el servicio, se vuelve a generar la variable o se pierde el panel, la clave se pierde y hay que **rotar** (clave nueva, `kid` nuevo, reemitir licencias). Las licencias ya firmadas siguen válidas en los equipos mientras su clave siga como `retired` en los instaladores. Esto contradice la frase «respaldo cifrado de Marcos» de `ROTACION_CLAVES_LICENCIA.md` (alta de clave, paso 1): el dueño decide si guarda además un respaldo cifrado de la semilla (más seguro ante pérdida, pero otra copia que proteger) o acepta rotar si se pierde.
- Render no regenera `generateValue` por sí solo en cada despliegue, pero tampoco sirve para rotar: al rotar hay que poner una semilla y un `kid` nuevos a mano.
- Un token filtrado permite pedir firmas dentro de las reglas del payload (no cualquier texto, pero sí licencias v3 con datos válidos): rotar el token en ambos servicios. Cada emisión de la API queda en `IssuedLicense`, así que un uso indebido se detecta ahí.
- El token viaja por HTTP dentro de la red privada de Render (no sale a internet).

## Pasos de arranque (los hace el dueño; nada de esto está hecho)
1. Crear el servicio privado con `deploy/render/license-signer.render.yaml` (pegado en el blueprint del producto o creado a mano). Render genera `LICENSE_SIGNING_SEED` y `LICENSE_SIGNER_TOKEN`. Elegir `LICENSE_SIGNING_KID`.
2. Como el servicio es privado, no se alcanza desde internet: leer `GET /public-key` desde un intérprete de comandos del servicio de la API (`curl "http://$LICENSE_SIGNER_URL/public-key"`) o desde el de comandos del propio firmador. Devuelve `kid`, `publicKeyPem` y `fingerprint`.
3. Comprobar la huella en otro canal: `node -e "const c=require('crypto');console.log(c.createHash('sha256').update(c.createPublicKey(require('fs').readFileSync(0)).export({type:'spki',format:'der'})).digest('hex'))" < clave.pem` debe dar la misma `fingerprint`.
4. Registrar la huella en `instalador/tools/license-trusted-keys.json` como `{"kid","fingerprint","status":"active"}` (PR revisado; este cambio **no** agrega ninguna huella de producción).
5. En la API: `LICENSE_TRUSTED_PUBLIC_KEYS={"<kid>":"<PEM>"}`, `LICENSE_SIGNER_TOKEN` (el mismo valor) y `LICENSE_SIGNER_URL` (`fromService` con `property: hostport`). Redesplegar la API.
6. Poner la pública en el secreto `NEXORA_LICENSE_PUBLIC_KEY` del entorno `release` y construir, como en `ROTACION_CLAVES_LICENCIA.md`.
7. Probar con una instalación de prueba desde `/plataforma`: la emisión debe quedar en el registro y el cliente debe aceptarla.

## Rotación
Sigue `ROTACION_CLAVES_LICENCIA.md`, con estas particularidades del firmador:
1. Crear el servicio (o cambiar las variables) con una semilla nueva y un `kid` nuevo; leer la pública nueva y registrar su huella `active`.
2. Agregar la pública nueva a `LICENSE_TRUSTED_PUBLIC_KEYS` de la API **sin quitar la vieja**; la anterior pasa a `retired` (gracia de 90 días) y los instaladores llevan ambas.
3. Reemitir las licencias desde el panel. Recordar que `/license/renew` solo rearma licencias del `kid` del firmador actual: tras rotar hay que reemitir, no renovar.
4. Si la semilla se perdió (no se puede firmar con la clave vieja): igual, pero la clave vieja queda solo para verificar. Si se filtró: marcarla `compromised` y reemitir a todos sin gracia.

## Costo aproximado
Un servicio privado de Render con el plan mínimo (`0.5c-512mb`, el mismo identificador que ya usa la web del producto). **Verificar en el panel de Render** el precio mensual vigente: no se consultó. Uso esperado muy bajo (unas pocas firmas por emisión o renovación).

## Pruebas
`tests/firmador-licencias.test.ts` (37): firma verificada con el `LocalLicense` real del cliente, token ausente o malo, límite de tasa, payloads mal formados o enormes, `/public-key` sin material privado, arranque sin semilla o con semilla mala (proceso real compilado), ningún secreto ni payload en stdout/stderr del proceso real, y `HttpLicenseSigner` contra firmador caído, tiempo agotado, respuesta basura y firma falsa (la API responde 503/502 y no entrega nada).

## Pendiente o sin decidir
1. Respaldo o no de la semilla (arriba).
2. Valor del plan y costo real en el panel de Render.
3. Quién y cuándo lee `/public-key` y registra la primera huella de producción (hasta entonces todo build `-ProductoLocal` falla a propósito).
4. Las reglas de fechas del firmador (soporte máx. 10 años, emisión no futura) son límites de seguridad nuevos; si el negocio necesita otros, se ajustan en `apps/license-signer/src/payload.ts`.
5. Con un solo proceso, el límite de tasa se pierde al reiniciar; no es problema con una instancia.
