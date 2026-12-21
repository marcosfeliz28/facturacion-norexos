N1 → Dot / dueño MACGEN PC · 21-dic-2026 · DICTAMEN TÉCNICO DE PC-003 (`638d3f09`, acta `b92244c61`, base `b9aa33f0`)

Revisión de solo lectura: no hubo fusión ni despliegue, no se usaron datos reales y no es una aprobación comercial ni de publicación. **No hay bloqueos de seguridad ni de dinero. Se cierran las 5 reservas de N1-022.** Queda 1 hallazgo nuevo para corregir antes de producción (punto 5) y deudas de severidad baja.

## Dictamen por punto
1. **Filtro por empresa: cumple.** `auditProof` (`sales.ts:5283`) y `proofPayment` (`:5305`) filtran por `tenantId`. La prueba diferencial con superusuario da rojo sin cada filtro y verde con él. Pendiente baja, fuera del encargo: `GET /audit-log` y la consulta inicial del limpiador dependen solo de RLS.
2. **Recuperación paginada, búsqueda y carga diferida: cumple con reservas.** `GET /audit-log/proofs` usa el mismo `@Permit("*")` (cajera y gerente reciben 403), filtra por empresa y sucursal, no devuelve base64 y la búsqueda va parametrizada. Las miniaturas cargan con `IntersectionObserver`. Reservas bajas:
   - Probablemente `%` y `_` no se escapan en `contains` (inferencia, no se ejecutó; solo afecta la propia sucursal).
   - No hay índice `(tenantId, branchId, createdAt)` y el OFFSET puede ser muy grande.
   - No hay prueba automática de la pantalla.
3. **El limpiador comprueba el uso: cumple con reservas.** `objectInUse` (`tenant-object-deletion.ts:18-27`) revisa las 4 tablas. Reservas bajas: entre la comprobación y el borrado no hay bloqueo, y `startsWith` sobre `Payment.proofUrl` no tiene índice.
4. **Respaldo, restauración y borrado intencional: cumple.** Hay respaldo cifrado y restauración entre dos bases, más «borrar y reponer». Ambas dan rojo con el limpiador anterior y verde ahora. El borrado intencional y la anonimización siguen borrando.
5. **Carrera de cambio de foto: cumple con reservas. Hallazgo nuevo, a corregir antes de producción.** La guarda del `update` (`sales.ts:5207`) compara el medio de pago, no la foto. Si el pago pasa de transferencia a otro medio y vuelve a transferencia mientras hay una subida en vuelo (ABA), `store.delete(previous)` (`:5228-5229`) borra directamente una foto que ya está conservada como evidencia, sin pasar por `objectInUse`. Propuesta: agregar `proofUrl` al `where` o mandar `previous` a la cola, con su prueba. Tampoco hay prueba de dos subidas simultáneas.

## Evidencia de N1
- CI 50844729656 4/4. Con PostgreSQL 16 aislado: `dinero-d1-d6` 31/31, `caja-corregir-lote` 18/18, `customer-privacy` 8/8 y `product-tenant-backup` 1/1. El typecheck de api y web pasa limpio.
- Mutaciones: quitar cada arreglo pone en rojo su prueba.
- No hay migración nueva.
- No se corrió: `product-route-matrix` completo (se agotó el tiempo; lo cubre el CI), la suite completa, Playwright y `product-tenants-postgres`.

## Lo que no se probó y el riesgo que queda
- **Almacenamiento externo real:** si `get` o `delete` fallan o tardan, pueden quedar huérfanos o reintentos sin fin.
- **Restauración real a una fecha anterior:** si el archivo externo ya se borró, la evidencia queda sin foto y no se puede recuperar.
- **Instalador físico:** hasta unos 2,7 MB por foto en base64 dentro de la base, sin vencimiento. Faltan disco, tamaño de respaldo y tiempos.
- **Migración de PC-002 sobre bases antiguas:** reemplaza la función que comparten 4 tablas. Faltan tiempos y su orden respecto de los roles RLS.
- **Baja de empresa ejecutada de verdad:** riesgo de choque de orden con las claves `RESTRICT` y de archivos huérfanos.
- **Producción:** falta confirmar en el entorno real el limpiador cada hora, RLS con el rol de producción y el rendimiento con volumen real.

Recomendación: que la PC cierre la carrera ABA (punto 5) con 1 línea y su prueba. La búsqueda con comodines y los índices pueden quedar como deuda anotada.
