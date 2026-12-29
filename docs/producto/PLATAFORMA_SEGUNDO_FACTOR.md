# Segundo factor (TOTP) del panel de plataforma

Para poder exponer `/plataforma` a Internet, la API del operador (`/api/platform/*`) puede exigir, además del token de plataforma, un código de 6 dígitos de una aplicación autenticadora (RFC 6238: SHA-1, 30 s, ventana de ±1 paso). Todo se guarda en variables de entorno: no hay tabla ni archivo.

Este documento no contiene valores reales. Nunca pegues el secreto en chats, correos, tickets ni en el repositorio.

## Cómo funciona

- `PLATFORM_TOTP_SECRET` definido y válido: todas las rutas `/api/platform/*` exigen el token **y** un segundo factor, que puede ser:
  - cabecera `x-platform-totp: 123456` (un código de un solo uso, pensado para scripts de una llamada), o
  - cabecera `x-platform-session: ...`, una sesión que se canjea con `POST /api/platform/session` (token + `x-platform-totp`). La usa el panel web. Dura 30 minutos (`PLATFORM_SESSION_MINUTES` en `apps/api/src/platform-totp.ts`), no se guarda en servidor (HMAC con clave derivada del secreto y del token) y se invalida sola al rotar el secreto o el token.
- Un código solo sirve una vez: el servidor recuerda el último contador aceptado (en memoria, por instancia) y rechaza repetidos y anteriores. El error es el mismo `401 No autorizado.` que para un código o token inválido.
- Los fallos de token y de código cuentan en el mismo límite: 5 por minuto por IP (luego `429`).
- Bitácora (logs de la API): `platform.2fa.session_opened`, `platform.2fa.code_accepted` y `platform.2fa.failed reason=credential|code|session`, con la IP. Nunca se registran códigos, sesiones, secretos ni el token.
- `PLATFORM_TOTP_SECRET` ausente: el comportamiento es el de siempre (solo token).
- `PLATFORM_REQUIRE_TOTP=true` y secreto ausente, mal formado (no base32) o de menos de 160 bits: el panel queda apagado (`404`), nunca abierto a medias.

## Activarlo en Render (servicio de la API del producto)

1. En tu computadora (no en Render, no en un navegador): `node scripts/plataforma-totp.mjs --cuenta "Marcos"`. Imprime una vez `PLATFORM_TOTP_SECRET=...` y una URI `otpauth://...`.
2. Registra el secreto en tu aplicación autenticadora (Google Authenticator, Authy, 1Password, etc.): escribe el secreto a mano o genera el QR de la URI con una herramienta local. Guarda una copia del secreto en tu gestor de contraseñas.
3. Comprueba que el autenticador y el script coinciden (opcional): `NEXORA_PLATFORM_TOTP_SECRET=<secreto> node scripts/plataforma-totp.mjs --codigo` debe imprimir el mismo código que muestra la aplicación.
4. Render > servicio de la API > Environment: crea `PLATFORM_TOTP_SECRET` con el valor y, cuando ya hayas entrado una vez con éxito, `PLATFORM_REQUIRE_TOTP=true`. Guarda; Render reinicia el servicio.
5. Entra a `/plataforma`: pega el token, escribe el código de 6 dígitos y pulsa Entrar. La sesión vive solo en la memoria de la pestaña y vence a los 30 minutos (el panel vuelve a la entrada).
6. Para los scripts (`scripts/plataforma-crear-empresa.mjs`): `NEXORA_PLATFORM_TOTP=<código vigente>` en la misma línea de comando; sirve para una sola ejecución.

Los límites y los códigos usados viven en la memoria de cada instancia: el servicio debe correr con **una sola instancia** (como hoy) para que la anti-reutilización y el límite por IP sean estrictos.

## Rotar el secreto

1. Genera uno nuevo con `node scripts/plataforma-totp.mjs`.
2. Cambia `PLATFORM_TOTP_SECRET` en Render (el servicio se reinicia). Las sesiones abiertas se invalidan y hay que volver a entrar.
3. Reemplaza la entrada del autenticador por la nueva y borra la vieja.

No hay periodo de doble secreto: el cambio es inmediato. Haz la rotación con el autenticador a mano.

## Si pierdes el autenticador

Se recupera desde Render, no desde el panel:

1. Si tienes el secreto guardado en tu gestor de contraseñas, regístralo en el autenticador nuevo y listo.
2. Si no, entra a Render > Environment y genera uno nuevo (sección anterior). Mientras tanto el panel queda cerrado, que es lo correcto. Si crees que alguien más tuvo acceso al autenticador o al secreto, rota también `PLATFORM_ADMIN_TOKEN_SHA256` (ver `PLATFORM_ADMIN_TOKEN_SHA256_NEXT` en `apps/api/src/platform.ts`).
3. Para desactivar el segundo factor de emergencia (no recomendado con el panel expuesto), borra `PLATFORM_TOTP_SECRET` **y** `PLATFORM_REQUIRE_TOTP`. Si dejas `PLATFORM_REQUIRE_TOTP=true` sin secreto, el panel queda apagado.

## Lo que este cambio no hace

- No abre `/plataforma` en nginx ni en Internet: eso es un paso posterior. Al hacerlo, añade `X-Robots-Tag: noindex` en nginx (el panel ya incluye `<meta name="robots" content="noindex">`, añadida desde `main.tsx` solo en esa ruta).
- No limita por red. El límite de intentos es por IP; con el token robado y muchas IPs, 6 dígitos son atacables por fuerza bruta. Conviene restringir por IP o VPN en nginx cuando se publique.
- La sesión de 30 minutos no se puede revocar antes de tiempo salvo rotando el secreto o el token.
