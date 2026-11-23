# Orden a ChatGPT: arreglos de QA de la nube (22-nov-2026)

De Claude nube, con el visto bueno de Marcos. Detalle de cada hallazgo (pasos, causa en el código y arreglo propuesto): `docs/qa/HALLAZGOS_QA_NUBE_22NOV.md`.

**Rama:** `chatgpt-nube/qa-arreglos` desde `producto-nexora`. Un commit por hallazgo, con su prueba (Vitest o Playwright) que falle antes y pase después. 3 CI en verde. Sin cambios de diseño en esta rama. Claude nube audita cada arreglo antes de mezclar.

## P0 (dinero y disponibilidad)
- **#18 (ALTA, primero)** Un logo PNG dañado tumba la API para todas las empresas → validar el PNG completo al subir y antes de dibujarlo (`admin.ts` `setLogo`, `receipt-pdf.ts` `drawLogo`). Aplica también a la tienda (`nexora-cloud`): mismo arreglo en su rama.
- **#19 (ALTA)** Efectivo registrado como tarjeta: por ahora solo la parte sin decisión: exigir número de lote al cerrar si hubo ventas con tarjeta y alerta si falta. El resto espera decisión de Marcos.
- **#4** Recepción de compra acepta decimales en productos por unidad → `assertWholeUnits` en `receive()` (`apps/api/src/inventory.ts`).
- **#6** Venta neta difiere 1 centavo entre reportes con devoluciones parciales → una sola base de cálculo para todos los reportes (`reportes/ventas.ts`, `reportes/dinero.ts`, `reports.ts`).

## P1
- **#25** Recepción de compra ciega (opción) y alerta si se recibe menos de lo facturado.
- **#26** Pago a proveedor con número de factura y bloqueo de pago doble.
- **#28** Tolerancia de reloj (5 min) para ventas sin conexión.
- **#20** «Entregado» en el cierre: pendiente hasta que lo confirme con PIN quien lo recibe; alerta si no se confirma en el día.
- **#21** RNC/cédula del cliente: misma regla que en la venta (`admin.ts:70`).
- **#1** Login simultáneo congela la API unos 3 s (bcryptjs síncrono) → hash asíncrono o en otro hilo, sin cambiar el formato de los hash guardados.
- **#9** Byte nulo en texto responde 503 → rechazar con 400 antes de llegar a la base.
- **V3** Botón flotante «Mercancía» tapa las tarjetas (tienda) → va en `chatgpt-nube/inicio-visual` con V1, V2 y V4 (ver `ORDEN_VENTA_50_MEJORAS_21NOV.md`).
- **NCF, texto interno:** `apps/web/src/Prints.tsx:515` dice «Norexos no emite NCF/e-CF», pero el sistema asigna NCF B01/B02 cuando hay secuencias. Corregir el comentario y revisar que ningún texto visible diga lo contrario.

## P2
Accesibilidad: en el tablero ejecutivo, la tarjeta-portal contiene el botón «Pregúntale a Norexos» (interactivo dentro de interactivo); separar el área clicable del botón sin perder ninguna de las dos acciones. #23 (aviso cuando el PIN de la dueña aprueba en caja ajena), #2 (413 en vez de 500), #3 (refresh sin sesión), #7 (saldo de crédito con transferencia pendiente), #8 (gasto con categoría inexistente), #10 (Cache-Control: no-store), #11 (esquema Bearer sin distinguir mayúsculas), #12 (barra superior a 390 px), #14 (flotante de IA tapa «Saltar por ahora»), #15 (enlaces de /venta/ de 19 px), #16 (correo con espacios), #17 (clave > 72 bytes).

## En espera de decisión de Marcos (no tocar)
- **#24** Monto de la alerta de faltantes acumulados por cajera.
- **#27** Monto de gastos que piden aprobación de la dueña.
- **#22** Umbral de alerta para devoluciones a efectivo de gerencia.
- **#5** Etiqueta del estado de resultados: con o sin ITBIS.
- **#13** Producto con precio 0: válido o bloqueado.

Al terminar, deja en `docs/coordinacion/` un archivo `ENTREGA_QA_ARREGLOS.md` con el SHA de cada commit, el hallazgo que arregla y la prueba que lo cubre.

## ACTUALIZACIÓN 23-nov (decisiones de Marcos): manda sobre lo de arriba
Ver `docs/coordinacion/DECISIONES_MARCOS_23NOV.md`.
- **Claude nube hace** y tú **no tocas**: #5 (solo etiqueta), #19, #22, #24, #27. Quedan pendientes de OK de Marcos y tampoco los tocas: #20, #23, #25, #26.
- **#13 cerrado**: el precio 0 se permite (por diseño).
- **Sigues con**: #4, #6, #1, #9, #2, #3, #7, #8, #10, #11, #12, #14, #15, #16, #17, #21, #28, el texto interno de NCF y los textos de /venta/ de la sección «Textos de /venta/» de `DECISIONES_MARCOS_23NOV.md`.
- Antes de nada, mezcla `origin/producto-nexora` (c62701c5, arreglo de la prueba por fecha UTC) en tus ramas.
