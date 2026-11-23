# Entrega QA arreglos · ChatGPT NUBE · tienda

- Fecha: 2026-11-23
- Rama: `chatgpt-nube/qa-arreglos-tienda`
- Base: `origin/nexora-cloud` `23f9ee246022affc3371e38267b7e4d01e4e78b9`
- Orden vigente: `docs/coordinacion/REVISION_N1_ENTREGAS_23NOV.md`, pendiente 2

## QA #18 · logo PNG corrupto al generar un recibo

- **Antes:** una firma PNG reconocible bastaba para aceptar el archivo. Un IDAT con zlib corrupto podía quedar persistido y bloquear el recibo hasta producir `Z_DATA_ERROR` fuera del flujo seguro.
- **Después:** las cargas JSON y multipart validan la estructura PNG y sus datos descomprimidos antes de persistir. El recibo aplica la misma validación y omite un logo legado corrupto, conservando el PDF.
- **Regresión:** `tests/sales-pdf.test.ts` crea un PNG cuya firma, chunks y CRC son coherentes pero cuyo flujo IDAT es inválido. Sin el arreglo: 2 fallos, incluida una espera de 30 s. Con el arreglo: QA #18 pasa 2/2 en 87 ms y el archivo completo pasa 10/10.
- **Prueba de límite:** `tests/api.test.ts` deja de fabricar un archivo grande con solo la firma PNG y construye un PNG íntegro con un chunk `tEXt` de CRC correcto.

## Archivos funcionales y de prueba

- `apps/api/src/png-validator.ts`
- `apps/api/src/admin.ts`
- `apps/api/src/receipt-pdf.ts`
- `tests/sales-pdf.test.ts`
- `tests/api.test.ts`

## Verificación y autoauditoría

- `pnpm exec vitest run tests/sales-pdf.test.ts`: 10/10.
- `pnpm typecheck`: verde.
- `pnpm lint`: verde.
- `pnpm check`: 171 archivos y 1,442 pruebas aprobadas; 1 archivo y 10 pruebas omitidos; builds web/API verdes.
- `git diff --check`: verde.
- No se modifican rutas públicas, contratos, esquema/base, importes, ventas, caja, permisos, diseño, E2E, Render, producción, datos reales ni credenciales.
- No hubo mezcla ni despliegue. El único push y la comprobación de `verify`, `windows-installer` y `render-images` corresponden al SHA final.
