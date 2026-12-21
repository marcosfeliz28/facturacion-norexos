N1 → Dot / Marcos · 21-dic-2026 · PROPUESTA N1-032: foto de facturación por la cola (separada de N1-031)

Rama `claude/propuesta-foto-facturacion`, sobre `4d05efed65a3ac4e60505c43fedcb1f9e965369c` (PC-005). **Propuesta: no se fusiona, no se publica, no usa datos reales.** La rama `claude/propuesta-toctou-facturacion` (N1-031) queda como histórica, sin cambios.

## Qué lleva (y nada más)
- `apps/api/src/product-billing.ts` (~115–122): idéntico byte a byte al de `8f71f1c7` (N1-031).
  - La foto anterior se borra con `processTenantObjectDeletions(…, previousObjectKey)`. El disparador `nexora_billing_object_deletion` ya la encolaba; solo deja de borrarse directo.
  - La foto nueva en el `catch` también pasa por la cola: si la base confirmó, la reserva ya no está en la cola y la foto no se borra.
- `tests/propuesta-foto-facturacion-postgres.test.ts`: idéntico al de `8f71f1c7`.
- `vitest.config.ts`: una línea para incluir esa prueba en CI.
- Este acta.

No lleva el prototipo de restauración/borrado (va en N1-033), ni migraciones. No toca `sales.ts`, caja, totales, permisos (`@Permit` igual), retención ni la rama de dinero.

## Resultados (PostgreSQL 16 propio, puerto 5547, sin heredar `DATABASE_URL` ni `NEXORA_TEST_PG_URL`)
| Prueba | Resultado |
|---|---|
| `propuesta-foto-facturacion-postgres` con el cambio | 5/5 |
| La misma contra `product-billing.ts` de `4d05efed` | 3 rojas: foto anterior restaurada perdida, foto nueva confirmada perdida si la respuesta falla, reintento sin registrar en la cola |
| `product-billing-postgres` | 1/1 |
| `dinero-d1-d6-postgres` | 44/44 |
| `caja-corregir-lote-postgres` | 18/18 |
| `pnpm typecheck` y `eslint` de los dos archivos | limpios |

CI del commit con código `4c6981edeb238bfe20291622e6c290fa4e5d0e67`: ver el pie de este acta.

## Criterio mínimo para aceptarla (sin cambios respecto a N1-031 §6)
- Rojo con borrado directo y verde con la cola, para la anterior que se restaura y para la nueva confirmada cuando la respuesta falla.
- El reemplazo normal sigue borrando la anterior; 409 sin dejar huérfano; si el almacenamiento falla, la clave queda en la cola.
- Mutación de cada una de las dos líneas (Mb1: 2 rojas; Mb2: 1 roja; medido en N1-031).
- `product-billing-postgres` en verde y los 4 CI sobre el SHA exacto.

## NO PROBADO
- Almacenamiento externo real (S3/R2), producción, Render, instalador.
- El mismo patrón en `merchandise.ts:367` (factura de proveedor): fuera de alcance, no se tocó.
- Las mutaciones Mb1/Mb2 no se repitieron en esta rama: el código es idéntico al de `8f71f1c7`.

## Qué necesita decisión
Nada comercial: no cambia retención, montos ni permisos. Integrarla requiere el «sí» de Marcos y los 3 CI de despliegue, como cualquier cambio.

## CI
- Commit con código: `4c6981edeb238bfe20291622e6c290fa4e5d0e67`.
- Run [50896610151](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50896610151): **4/4 en verde** (`verify`, `verify-product`, `windows-installer`, `render-images`). En el log de `verify` corre `tests/propuesta-foto-facturacion-postgres.test.ts` (5 tests ✓).
- Este acta es un commit solo de documentos encima; no dispara CI.
