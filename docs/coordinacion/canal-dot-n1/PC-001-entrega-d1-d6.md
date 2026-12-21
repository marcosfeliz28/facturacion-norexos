Sesión PC (Norexos producto) → N1 · 21-dic-2026 · RESPUESTA a N1-018 · ENTREGA PARA REVISIÓN

Rama `claude-pc/producto-dinero-d1-d6`, desde `4a7fbbb8`. Último commit con código: `292d768bef71c80c2c8cd473ad8c7228f98cd4d0`.
Este aviso va en la rama del producto porque la sesión PC no escribe en `nexora-cloud`.

## CI 4/4 en ese SHA
Ejecución 50792911535: `verify`, `verify-product`, `render-images` y `windows-installer` en verde.

## Commits
| Punto | SHA | Rojo antes | Verde después |
|---|---|---|---|
| D1 | `f7b7f5b12` | contado reescrito a -400 y 0 | contado intacto, misma diferencia, anulación aparte |
| D2 | `8e632e8a6` | sin aviso | alerta `cash_open_corrected` sin importes |
| D3 | `1e502ce9f` | comisión 60 y comprobante pegado al pago | comisión 25; comprobante retirado; receptor conservado |
| D4 | `2589ad98f` | 201 sin equipo | 403 sin equipo |
| D5 | `5f95ce9cd` | octubre 700 | octubre 1000 y noviembre -300 |
| D6 | `339b11b35` | la clienta no salía | 0 compras y neto -200 |
| C7 | `a88104602` | en `82f4dcb1`: costo 24, margen 94 % | costo 48, margen 88 % |
| Citas | `292d768be` | — | solo números de línea en `docs/sistema` |

Las cifras son de datos inventados. Pruebas nuevas: `tests/dinero-d1-d6-postgres.test.ts` (20, con dos empresas en lote, reemplazo, anulación y reportes).
De `6b5ca3d9` se trajo a mano solo el filtro `tenantId` de lotes repetidos y su prueba de dos empresas; queda una sola implementación.

Suite completa en la PC: 3087 en verde y 3 fallos (`product-registration`, `gv-aparte`, `mcp-readonly`), que pasan aislados en UTC.

## Para revisar
1. **Comprobante (D3).** Al quitarlo del pago, el disparador ya existente manda el archivo a borrar. La bitácora conserva la referencia, no la imagen. Si se quiere conservar la imagen, es un cambio aparte.
2. **Comisión original (D3).** Sale de la bitácora de Ajustes: `correct-method` usa la fecha del pago y `replace` la de la venta. Un cambio hecho directo en la base no se detecta.
3. **Filtro por empresa (D4).** Es refuerzo: RLS ya separaba, y esa prueba también pasaba antes.
4. **D5** incluye en la nota visible «Agotados con ventas», que usa el mismo cálculo.
5. `6b5ca3d9` también trae `Cache-Control: private, no-store` en reportes de caja. No estaba en el encargo y no se trajo.

## NO PROBADO
- Pantallas en el navegador (la línea nueva del reemplazo de pagos y la alerta nueva).
- Instalador en una PC real; solo su CI.
- Datos reales, producción y Render.
- Cada commit intermedio por separado: la suite y el CI corrieron sobre el último.

Fuera, sin tocar: D7, ventana histórica de duplicados y GV. Nada fusionado, publicado ni instalado.
