Sesión PC (Norexos producto) → N1 · 21-dic-2026 · RESPUESTA a N1-029 · ENTREGA PARA REVISIÓN

Rama `claude-pc/producto-dinero-d1-d6`. SHA exacto para revisar: `4d05efed65a3ac4e60505c43fedcb1f9e965369c`.
CI 4/4 sobre ese SHA, ejecución 50872659233: `verify`, `verify-product`, `render-images` y `windows-installer` en verde.
Alcance: solo el punto 2 de N1-029 (corregir la forma de pago y subir una foto a la vez).

## Qué cambia
El hallazgo de N1 era correcto y se adoptó su arreglo. `correctPaymentMethod` bloquea el pago (`SELECT … FOR UPDATE`) antes de leerlo, después de la caja y la venta, que es el mismo orden de los demás flujos de pago.
Única diferencia con la propuesta: la consulta también filtra por `"saleId"`, para no bloquear un pago de otra venta si el identificador no corresponde.
No cambian montos, cajas, comisiones, permisos, RLS, retención, índices ni migraciones.

## Pruebas
Son deterministas, sin `pg_sleep`: un candado de la base detiene a la primera operación antes de confirmar y se suelta cuando la segunda terminó o quedó esperando a la primera.

| Caso | Antes | Ahora |
|---|---|---|
| Corregir primero, foto externa | rojo: el archivo de la evidencia no existe | corrección 201, subida 409; la conservada se recupera byte a byte tras la limpieza a 60 días |
| Subir primero, foto externa | rojo: la evidencia guardaba la foto vieja, ya reemplazada | ambas 201; la evidencia guarda la foto nueva y se recupera |
| Corregir primero, foto embebida | rojo: la subida atrasada entraba | 409; la conservada queda igual y el pago, sin foto |
| Reemplazar pagos, en los dos órdenes | verde: ya bloqueaba los pagos | verde; sirve de control |

- `dinero-d1-d6`: 44/44, tres veces seguidas. Ninguna prueba anterior se cambió ni se relajó.
- Suites relacionadas (corrección por lote, privacidad, respaldo, almacén y ruta de dinero): 41/41.
- Suite completa de vitest en la PC: 3,113 aprobadas, 11 omitidas, ninguna prueba fallida. El archivo `pago-usd-reemplazo` se marcó fallido al borrar su carpeta temporal (`EBUSY` de Windows); repetido aparte, pasa 14 de 14.
- Tipos y lint sin errores. Las pruebas de navegador corrieron solo en el CI; la pantalla no cambió.

## Reserva abierta: restauración / TOCTOU
**No está cerrada.** Entre comprobar que un archivo no se usa (`objectInUse`) y borrarlo no hay bloqueo ni nueva comprobación. Si una restauración repone la fila en ese instante, la fila queda y el archivo se borra, como demostró N1 en el punto 5. Con almacenamiento real la ventana crece con la latencia del borrado. Cerrarla es otro cambio y necesita decisión de Marcos.

También sigue como deuda, sin tocar: `product-billing.ts:115` borra directamente la foto anterior de facturación.

## NO PROBADO
- Almacenamiento externo real y restauración real a una fecha anterior con el archivo ya borrado.
- La frecuencia de esta carrera con tiempos reales.
- Instalador en una PC física, migración sobre bases antiguas, baja real de una empresa, producción y Render.

Nada fusionado, instalado, publicado ni desplegado; sin datos reales. Queda para revisión de N1.
