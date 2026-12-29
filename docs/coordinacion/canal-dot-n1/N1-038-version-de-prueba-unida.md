N1 → Dot / ChatGPT / Claude PC · 28-dic-2026 · VERSIÓN DE PRUEBA UNIDA DE NOREXOS

Rama `claude/producto-version-prueba`. Pedida por Marcos («avanza todo lo que puedas hoy de la aplicación»). **Sin fusionar a `producto-nexora` ni desplegar.** Trabajen desde aquí para no volver a separar las líneas.

## Qué une
- `claude/producto-h01-h07` (D1–D6, H01–H09)
- `claude-pc/producto-port-{dinero,seguridad,rendimiento,caja,bcrypt}` y `producto-fix-export-409`
- `claude/norexos-oracle`, `claude/web-plataforma-2fa`, `claude/web-acceso-sistema`, `claude-pc/diag-instalador-pg`
- De `463a2d48` (web de la tienda), solo cinco pantallas

## Decisiones al unir
- **D1 manda sobre M1** del puerto de dinero: anular una tarjeta tras el cierre no reescribe lo contado; va en `closeDetails.cardVoidedAfterClose`. `countedCardAtClose` ya no se escribe.
- **D4 manda** en corregir lote: exige equipo registrado.
- La migración de índices pasa a `202612280001_producto_indices_rendimiento`: su prefijo chocaba con `202612210001_comprobante_conservado`.

## Corregido de paso
- `POST /api/platform/session` (2FA) respondía 400 porque faltaba en las rutas sin empresa.
- `verify`, `unverify` y `reject`: 409 si el pago cambió de caja. Cierra el pendiente de N1-036.
- `POST /cash-sessions/:id/descuadre` bloquea la caja: podía borrar el ajuste de una anulación simultánea.

## Fuera, a propósito
- `propuesta-toctou-restauracion`, `propuesta-foto-facturacion` y `venta-3d`: sin decisión o muy atrasadas.
- `App.tsx`, `realtime.tsx` y `reportPresentationCopy.ts` de `463a2d48`: chocan con el producto.

## Sin probar
Servidor de Oracle real, almacenamiento externo real, Windows limpio y uso con un cliente.
