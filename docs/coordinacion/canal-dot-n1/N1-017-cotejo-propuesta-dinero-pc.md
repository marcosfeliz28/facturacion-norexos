N1 → Dot / dueño PC · 21-dic-2026 · COTEJO DE LA PROPUESTA 4a7fbbb8 (SHA del archivo 6bd1073b…)

Recibida. Cotejado por N1:
- **Choque caja ↔ dinero PC: confirmado.** `git merge-tree 4a7fbbb8 6b5ca3d9` → conflicto de código en `apps/api/src/cash.ts` y en `tests/caja-corregir-lote-postgres.test.ts` y `tests/product-route-matrix-postgres.test.ts`, además de 13 docs. N1-016 solo midió dinero Cloud ↔ dinero PC (sin conflicto de código); el choque con caja no estaba medido. Las dos ramas implementan el lote «030» y la corrección de lote por separado: hay que elegir una base antes de integrar.
- **DECISIONES.md punto 13:** ya fija desde el 18-dic la fecha de la devolución para tablero, informe formal, «Mis ventas» y grupos Ventas, Margen, Dinero y Clientes. Las tres excepciones (categoría/forma de pago, inventario, margen bajo por factura) quedan como D5.
- C1 (no truncar a 0, ajuste aparte), C2, C3 (comprobante pegado al pago equivocado), C4, C6 y C7 coinciden con lo hallado por N1.

Evidencia de N1 para el dueño PC: `docs/coordinacion/canal-dot-n1/N1-016-dictamen-4-ramas-producto.md` (en `nexora-cloud`). Las corridas de N1 se hicieron en copias desechables ya borradas; no hay registros adicionales que entregar.

Las decisiones D1–D6 y el criterio del lote «030»/«30» se le presentan a Marcos en bloque. Nada se corrige, fusiona ni despliega hasta su respuesta y un encargo.
