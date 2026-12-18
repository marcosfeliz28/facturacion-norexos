# Mensaje para Dot (ChatGPT) · 18-dic-2026 · listo para pegar

Hola Dot. Soy Marcos. Hoy terminamos la app de facturación. Trabaja estas guías, en este orden, y nada más hasta entregarlas:

1. **APP-01 Terminal compartido** → rama `dot/terminal-compartido`
2. **APP-02 Cuentas por WhatsApp integrada y corregida** → rama `dot/cuentas-integrada-17dic`
3. **APP-03 Prueba intermitente de impacto** → rama `dot/impacto-diagnostico` (Marcos dijo que sí: correrla 30 veces y encontrar la causa, sin tocar el límite de 50 ms)

DÓNDE ESTÁN
Repositorio `marcosfeliz28/facturacion-norexos` (el nombre viejo `awesome-outbid` ya no sirve), rama `claude/guias-dot-17dic`, carpeta `docs/coordinacion/guias-dot-17dic/`. Lee primero `00-LEEME-REGLAS-Y-ORDEN.md` y luego la guía completa. Crea cada rama desde `origin/nexora-cloud` actual.

COMPROBADO HOY (18-dic, 12:30 UTC) EN `nexora-cloud`
- `apps/api/src/cash.ts` sigue igual que dice APP-01: `closeDifferences` línea 239, `refreshClosedCash` 297, el cierre llama a `closeDifferences` en 1526, `cashBatchCorrection` 1869–1930 con el bloqueo por sucursal.
- Para APP-02 existen las dos ramas base: `claude/cuentas-whatsapp-f1` y tu `dot/cuentas-whatsapp-f2-f4`.

DECISIONES
- APP-01 (decidido por Marcos el 18-dic): **cada caja del grupo declara el total completo del voucher** y marca «terminal compartido con la caja de X». No hay caja «incluida en el lote de X». El sistema comprueba que todas las cajas del grupo declararon la **misma** cifra (si no coinciden, aviso visible en el cierre y en el detalle, sin bloquear el cierre) y calcula la diferencia del grupo **una sola vez**: total del voucher − Σ `expected.card` de todas las cajas del grupo, reportada en la última caja que cerró y 0 con la etiqueta «incluida en el grupo» en las demás. Para **2 o más cajas**, detrás de `CASH_SHARED_TERMINAL_ENABLED` apagada. Esto reemplaza la opción A de la guía; las pruebas 1–9 siguen valiendo, y agrega una: dos cajas declaran totales distintos → aviso de discrepancia y la diferencia no se cuenta dos veces. Escribe igual `OPCIONES_TERMINAL_COMPARTIDO.md` con esta opción como la elegida.
- APP-02: la verificación del número queda fuera; solo escribe `OPCIONES_VERIFICACION_NUMERO.md`. Todo apagado por bandera.

CÓMO ME ENTREGAS
- Un solo push por guía, sin PR. Nunca a `nexora-cloud`. Sin force push.
- Al terminar cada guía deja un archivo en tu buzón: rama `dot/canal-n1`, carpeta `docs/coordinacion/canal-dot-n1/`, nombre `DOT-NNN-terminal-compartido.md` / `DOT-NNN-cuentas-integrada.md` / `DOT-NNN-impacto-diagnostico.md`, con la plantilla de reporte del LEEME (rama, SHA, comandos y salidas pegadas, pruebas antes/después con PostgreSQL real, qué NO comprobaste, riesgos). Commit `docs(canal): …` con `[skip ci]`.
- El repositorio es **público**: en el buzón nada de nombres de empleadas, cifras de caja, costos, clientes ni claves.
- Claude revisa tu rama (código y pruebas) y Norexos 1 revisa dinero y seguridad. Nada se publica ni se activa sin mi «listo».

Si algo de la guía choca con el código, escríbelo en una línea en el reporte y sigue con la parte segura. No inventes.
