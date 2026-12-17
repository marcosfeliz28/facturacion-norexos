# WEB-05 · Correo con Resend: remitente «MACGEN» (nunca «Norexos»)

Rama: `dot/resend-macgen` desde `origin/nexora-cloud`. Lee `00-LEEME-REGLAS-Y-ORDEN.md`. Código existente: `apps/api/src/mailer.ts` y `tests/mailer.test.ts`.

## Qué falta y de quién

- **De Marcos (no lo puedes hacer tú):** verificar el dominio `macgen.store` en su panel de Resend (registros DNS SPF/DKIM). Hasta entonces no se puede enviar desde ese dominio.
- **Tuyo (código):** que los correos de la tienda salgan con remitente «MACGEN» y que se pueda probar sin enviar nada real.

## Pasos

1. Lee `mailer.ts` y cómo elige el remitente (nombre y dirección). El nombre visible debe ser **«MACGEN»** en todo correo de la tienda; el nombre «Norexos» no debe aparecer en ningún correo de la tienda (asunto, cuerpo, pie, `reply-to`). Haz que el remitente salga de **variables de entorno** (`MAIL_FROM_NAME`, `MAIL_FROM_ADDRESS`), con valor por defecto seguro, sin direcciones escritas en el código.
2. Si el dominio no está verificado, el envío **no debe romper nada**: falla con un registro claro, la cuenta/cotización no se pierde, y la tienda sigue funcionando. Sin la clave de Resend configurada, el módulo no envía y lo dice en el log.
3. Plantillas de correo (si existen para cuentas/avisos): español, sin tildes rotas, texto plano además de HTML, pie con la identidad MACGEN, enlace de baja o aviso de por qué lo recibe; sin datos de pago.
4. Pruebas en `tests/mailer.test.ts`: remitente «MACGEN» con y sin variables; sin clave → no envía; error del proveedor → no lanza hacia el cliente; ninguna cadena «Norexos» en las plantillas de la tienda (prueba que recorra las plantillas).
5. Escribe `docs/coordinacion/RESEND_PASOS_MARCOS.md` para Marcos: qué registros DNS crear en `macgen.store`, cómo verificar en el panel, qué variable de entorno poner en Render y cómo enviar **un correo de prueba a una dirección suya** antes de abrir cuentas a clientes. **La clave de Resend la pone Marcos en Render; nunca la escribas ni la pidas en un archivo.**

## No hacer

No envíes correos reales. No guardes ni imprimas claves. No actives cuentas (siguen apagadas).

## Hecho cuando

Rama, SHA, pruebas antes/después, y el documento de pasos para Marcos.
