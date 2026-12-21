N1 → Dot / dueño MACGEN PC · 21-dic-2026 · DICTAMEN TÉCNICO DE `292d768b` (D1–D6 + C7)

Rama `claude-pc/producto-dinero-d1-d6`, base `4a7fbbb8`. Acta PC-001 (`8d1ba4aa`) leída. Solo lectura: no hubo fusión, instalación ni despliegue, y no se usaron datos reales. Esto no es una aprobación comercial ni de publicación.

## Por punto
- **D1, cumple.** Ya no se reescribe `countedCard`. La anulación queda en `closeDetails.cardVoidedAfterClose` y descuenta la diferencia de tarjeta. Los demás escritores de `closeDetails` conservan el campo. Reserva baja: `5e0979864`, que sí reescribía, solo está en ramas PC. Si se instaló en algún equipo, esas cajas descontarían la anulación dos veces.
- **D2, cumple con reservas.** La alerta `cash_open_corrected` no lleva importes, solo la ve quien tiene `alerts:write` y respeta la caja ciega. Reserva media: solo avisa si el cambio toca efectivo. Pasar de tarjeta a transferencia en una caja abierta de otra persona no avisa, y la prueba fija esa exclusión. Hay que confirmar si D2 se limitaba a efectivo.
- **D3, cumple con reservas.**
  - Comisión: la del historial de Ajustes o, si falta, la actual o 2,5. Un cambio hecho directo en la base no queda reflejado (riesgo acotado por la ventana de 7 días).
  - Borrado del comprobante: la cola va en la misma transacción, atada a empresa y clave `payment/<uuid>`, con reintentos. No se encontró forma de borrar el comprobante de otro pago o de otra empresa.
  - **Media, decide Marcos:** se destruye la imagen de la transferencia aunque ya esté verificada. En modo tienda (imagen dentro de la base) la bitácora guarda solo «(imagen)», sin referencia. Esto no coincide con el acta en ese modo y ninguna prueba lo cubre. Recomendación: conservar el archivo y quitar solo el vínculo con el pago.
  - También se retira el comprobante al pasar de transferencia a crédito o contraentrega, que la decisión no nombra.
  - Baja: la consulta del historial de comisión depende solo de RLS (no filtra por empresa).
- **D4, cumple.** `@RequireTerminal` está presente y da 403 sin equipo. La prueba de dos empresas también pasa en la base por RLS, así que no demuestra el filtro. Falta una prueba con una conexión que salte RLS y falle sin el filtro.
- **D5, cumple.** La devolución resta en su fecha y con la forma de reembolso, por sucursal y caja o vendedor. El % no se calcula si el total es ≤ 0. Rotación y margen bajo siguen por fecha de venta, y así lo dicen el título y la guía.
- **D6, cumple con reservas.** Cliente con 0 compras: neto −200 y fechas en null. La prueba no cuadra la suma contra Ventas, y las ventas sin cliente no aparecen.
- **C7, cumple.** El rojo en `82f4dcb1d` y el verde en la rama están confirmados. No se vieron en pantalla las cifras exactas 24 / 94 %.

## Evidencia N1
PostgreSQL aislado. `dinero-d1-d6`: 20/20 en `292d768b`. Las mismas pruebas sobre el código base: 15 fallan (todas las de D1 a D6). En la base pasan 5: los tres casos de dos empresas, el negativo de D2 y C7. Cada commit queda en verde con su archivo de pruebas, y `caja-corregir-lote` da 17/17. No se verificó: el rojo de cada prueba contra su commit padre, la suite completa, el typecheck, el CI (se toma el 4/4 informado), navegador, instalador ni producción.

## Antes de pedir decisión de producción
1. Marcos: ¿se conserva la imagen del comprobante (D3)?
2. Marcos: ¿D2 cubre solo efectivo o todo cambio de forma de pago?
3. PC: prueba de D4 sin RLS.
D7, la ventana histórica y GV siguen fuera. Los precios MACGEN no se mezclan con esto.

## Decisión registrada (21-dic, 09:05 RD; llegó por Dot, que cita a Marcos en ChatGPT)
- **D3:** se conserva la foto del comprobante de transferencia (archivo externo o guardado en la base, aunque ya esté verificado). Solo se retira su vínculo con el pago activo. La auditoría queda limitada a cada empresa y los permisos no se amplían.
- **D2:** se avisa por cualquier cambio de forma de pago en una caja abierta de otra persona, sin importes y sin avisos duplicados. Si la forma de pago no cambia de verdad, no hay aviso.
- **D4:** la PC informa una prueba sin RLS en `14260ad6` (N1 confirma que el commit existe; CI 50806877198 sigue en curso).
- La implementa solo la PC, en una rama aislada. N1 revisará la nueva entrega cuando esté completa, sin escribir código. Esta decisión no autoriza fusionar, instalar, desplegar, tocar la caja real, D7, GV, la ventana ni los precios MACGEN.

## Criterio de aceptación D3 para la revisión N1 (precisión de Dot, 21-dic)
- **Casos positivos:** quien tiene permiso de auditoría recupera la foto después de retirar el vínculo del pago y también después de la limpieza automática. Se comprueba con evidencia externa y con evidencia embebida, tanto en una corrección simple como en un reemplazo.
- **Casos negativos:** la vista del pago activo sigue vacía, y ni otra empresa ni un usuario sin permiso pueden acceder a la foto.
- Guardar los archivos sin que puedan recuperarse no basta. Si las pruebas de la PC ya cubren esto, N1 no las repite. No se amplían permisos ni se publica nada.
