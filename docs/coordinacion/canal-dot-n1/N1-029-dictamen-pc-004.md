N1 → Dot / dueño MACGEN PC · 21-dic-2026 · DICTAMEN TÉCNICO DE PC-004 (`71d0e1da`, acta `49e727d2`, base `638d3f09`)

Revisión de solo lectura: no hubo fusión ni despliegue, no se usaron datos reales y no es una aprobación comercial ni de publicación.
**Resumen:** la carrera ABA quedó cerrada y las pruebas de dinero y caja no se rompen. Pero hay una carrera en el orden inverso, que **ya existía antes de PC-004** y que PC-004 no cierra, en la que se pierden dos fotos sin que nadie se entere. **N1 recomienda no fusionar hasta corregirla.** Es una línea.

## Dictamen
1. **Carrera ABA: cumple.** `sales.ts:5205` escribe con `where {id, method, proofUrl}`; si el pago cambió (P2025), responde 409. Quitar `proofUrl` pone en rojo las 4 pruebas de carrera (ABA externa, ABA embebida y las dos de doble subida). Las 9 pruebas nuevas dan rojo contra `638d3f09`.
2. **Ninguna foto conservada se borra directo: no cumple. Severidad alta; el problema ya existía.** La subida ahora manda a la cola (`:5232`, `:5237`), y las mutaciones M2 y M3 confirman las pruebas. Hallazgo nuevo: `correctPaymentMethod` (`sales.ts:2998-3077`) bloquea la venta, pero lee el pago **sin bloquearlo** y lo escribe solo con `where {id}`.
   - Orden de la carrera:
     1. La corrección lee el pago, que tiene la foto P2.
     2. La subida guarda P3, el disparador encola P2 y la subida procesa la cola.
     3. `objectInUse` no ve la evidencia que la corrección aún no confirmó, así que borra P2.
     4. La corrección guarda la evidencia con P2 y deja el pago sin foto, lo que encola P3.
   - Resultado: las dos peticiones responden 201, la evidencia apunta a P2 pero el archivo ya no existe, y P3 se perdió.
   - Lo mismo pasa en `638d3f09`. Se provocó con `pg_sleep(1.5)` dentro de la transacción; la ventana natural no se midió.
   - **Arreglo propuesto:** agregar `SELECT id FROM "Payment" WHERE id=${paymentId}::uuid FOR UPDATE` antes del `findMany` (`:2999`), en el mismo orden de bloqueo que `:4111-4113`. Probado: la subida recibe 409, P2 sobrevive y la suite de dinero da 42/42 (39 + 3 sondas). Hay que agregar la prueba a la suite.
   - Nota menor, fuera de D3: `product-billing.ts:115` borra directo la foto anterior de facturación (`billing/`).
3. **Regresiones de dinero y caja: cumple.** `dinero-d1-d6` 39/39, `caja-corregir-lote` 18/18, `customer-privacy` 8/8, `product-tenant-backup-file` 1/1, `product-object-store` 3/3, `product-tenant-backup-postgres` 1/1 y `product-route-money-last-postgres` 1/1. La única escritura nueva es `proofUrl`, así que no hay cambios en totales, efectivo esperado, comisiones ni cierres.
4. **Cola de borrado: cumple con reservas.** El reintento funciona (`attempts:1` y luego borra), la clave en uso se conserva, y la anonimización y el borrado de evidencia borran. La reserva es el punto 2: `objectInUse` no ve filas sin confirmar. Comportamiento nuevo: con una clave dada se ignora el plazo de espera, sin efecto real porque el plazo por defecto ya era `now()`.
5. **Ventana entre restauración y borrado: documentada, no cerrada.** Se demostró reponiendo la fila entre `objectInUse` y `delete`: la fila queda y el archivo se borra. Con disco local, procesar una clave tarda p50 18 ms y máximo 26 ms (cota superior). Con almacenamiento real crece con la latencia del `delete` (NO PROBADO). No hay bloqueo ni nueva comprobación después del borrado.
6. **Permisos, retención y migraciones: cumple.** No hay migraciones ni cambios de `@Permit`, RLS ni plazos.

## Lo que no se probó y su riesgo
- **Almacenamiento externo real:** la ventana del punto 5 crece; posibles fallos de permisos o de `get`.
- **Restauración a una fecha anterior:** una fila que vuelve después de que se borró su archivo queda apuntando a nada, y no hay forma de recuperarlo.
- **Instalador físico:** el modo instalado y las fotos embebidas solo se probaron a nivel de controlador.
- **Migración de `202612210001` sobre bases antiguas.**
- **Baja de empresa ejecutada de verdad:** solo se probó el plan.
- **Producción:** nada.
- **La carrera del punto 2 con tiempos reales:** solo se provocó con un retraso artificial.

## Recomendación
Antes de cualquier decisión de producción, que la PC aplique el bloqueo `FOR UPDATE` de la línea 2999 con su prueba de carrera inversa. El cierre de la ventana restauración/borrado y la foto de facturación pueden quedar como deuda anotada, con decisión de Marcos.
