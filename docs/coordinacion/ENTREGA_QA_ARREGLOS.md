# Entrega QA arreglos · ChatGPT NUBE

## QA P2 · controles anidados en el tablero ejecutivo

- **Orden comprobada:** `origin/nexora-cloud` `33e4ff6e968b7b8108e8031df243a879dee9cd65`, añadida después de la entrega QA #18. No estaba incluida en `0c1c3c3d` ni asignada a otro ejecutor.
- **Base actualizada:** `origin/producto-nexora` `87708e44fb3799a85052cef56142c0dbf8ab9e4f`, integrada sobre la entrega anterior sin reescribirla. Commit funcional: `b3a441d1`.
- **Antes:** cada `<article>` del tablero tenía `role="button"` y contenía el botón «Pregúntale a Norexos»; el árbol accesible quedaba con un control interactivo dentro de otro.
- **Después:** el portal del desglose vive en un `div` hermano del botón de IA. Conserva su nombre accesible, foco, clic, Enter y Espacio; el botón de IA conserva su acción independiente.
- **Regresión roja → verde:** `tests/inicio-integrado.test.ts` falló 1/15 antes porque el portal separado no existía; después pasó 15/15. El typecheck y el build web también pasaron.
- **Control completo:** tras generar Prisma localmente, tipos y ESLint pasaron; Vitest aprobó 318 archivos y 1,819 pruebas, omitió 1 archivo y 10 pruebas, y dejó un único fallo heredado en `tests/product-route-lote19-postgres.test.ts:288`. El mismo fallo (`FS-EMPRESAB` ausente) se reprodujo sin cambios sobre `origin/producto-nexora` `87708e44`.
- **E2E local:** `inicio-portales.spec.ts` no pudo iniciar su escenario porque el fixture intentó conectar a `127.0.0.1:3101` y recibió `ECONNREFUSED`; no se alteró la prueba. El CI final es la puerta para ese entorno.
- **Autoauditoría:** el diff funcional se limita a `ExecutiveDashboard.tsx`, su CSS y la regresión. No toca API, base, esquema, dinero, caja, permisos, datos reales, Render, producción ni despliegue.

- Fecha: 2026-11-23
- Rama: `chatgpt-nube/qa-arreglos`
- Base: `origin/producto-nexora` `23af0d71e221686af0a6acbfafcf45e953cd405b`

## QA #18 · logo PNG corrupto cierra la API al generar un recibo

- **Commit funcional:** `e49f27c8`.
- **Antes:** un archivo con firma/chunks PNG reconocibles pero flujo zlib IDAT corrupto pasaba la carga. Si ya estaba guardado, PDFKit devolvía el PDF y luego el error asíncrono `incorrect data check` podía cerrar el proceso.
- **Después:** las dos entradas de logo validan el PNG antes de guardar. El generador de recibos valida otra vez y omite un logo persistido dañado, pero conserva el resto del recibo.
- **Prueba de regresión:** `tests/sales-pdf.test.ts` cubre rechazo de carga sin transacción y recibo completo con logo corrupto preexistente. Falla en la base y pasa con el commit.

## Archivos del hallazgo

- `apps/api/src/png-validator.ts`
- `apps/api/src/admin.ts`
- `apps/api/src/receipt-pdf.ts`
- `tests/sales-pdf.test.ts`
- `tests/api.test.ts`

## Verificación y autoauditoría

- `pnpm exec vitest run tests/sales-pdf.test.ts`: 10/10.
- Regresión ampliada (`sales-pdf`, registro y rutas administrativas): 14/14.
- TypeScript, ESLint, Prettier y `git diff --check`: verdes.
- `pnpm check`: 318 archivos aprobados, 1 omitido; 1,797 pruebas aprobadas, 10 omitidas; compilaciones web/API verdes.
- Integración local: 45/46 archivos y 629/644 casos aprobados. Los 15 fallos pertenecen a respaldo de Drive por ausencia de `pg_dump`; no guardan relación con logos. El script no ejecutó E2E después de ese fallo, según su diseño.
- No se modificaron API pública, base/esquema, dinero, caja, permisos, diseño, `tests/e2e/**`, Render ni producción.

## Estado de CI

Pendiente del único push del SHA final. Se exige comprobar `verify`, `windows-installer` y `render-images` antes de aceptar la rama.
