# Entrega QA arreglos · ChatGPT NUBE

- Fecha: 2026-11-22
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
