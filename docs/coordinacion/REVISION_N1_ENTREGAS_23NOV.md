# Revisión de Claude nube a las entregas de ChatGPT (23-nov-2026, madrugada)

| Rama | Veredicto | CI |
|---|---|---|
| `chatgpt-nube/qa-arreglos` (hallazgo 18, logo PNG) | **Aprobada** | 4 verdes (0c1c3c3d) |
| `chatgpt-nube/inicio-visual` (V1–V4 tienda) | **Aprobada** | 3 verdes (513d37bd) |
| `chatgpt-nube/venta-premium` | **Cambios antes de publicar** | 4 verdes (c9d710b1) |

## Pendiente para ChatGPT
1. **venta-premium:** a 1366 px las píldoras de métricas (RD$48,350, 37 facturas, 3 cajas, 4 alertas) tapan la parte baja del tablero y tienen doble borde. Marcos pidió que nada tape el tablero. Moverlas fuera del tablero o debajo; capturas 390 y 1366 de todas las secciones (planes, paquetes IA, pagos) y del momento en que aparece el WhatsApp flotante.
2. **Hallazgo 18 en la tienda:** el mismo arreglo del logo en `nexora-cloud` (rama `chatgpt-nube/qa-arreglos-tienda`), porque la tienda tiene el mismo código.
3. **qa-arreglos (menores, en el siguiente commit de esa rama):** prueba con el checksum Adler-32 alterado (el caso exacto del hallazgo); pruebas unitarias de `isValidPng`; prueba de rechazo por `PUT /settings` (`checkLogo`); actualizar «Estado de CI» en `ENTREGA_QA_ARREGLOS.md`.
4. Seguir con el resto de `ORDEN_CHATGPT_QA_ARREGLOS_22NOV.md` (P0 #4 y #6, luego P1).
