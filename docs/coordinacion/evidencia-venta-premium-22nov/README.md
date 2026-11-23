# Evidencia de `/venta/` premium — revisión N1 del 23-nov-2026

- Rama: `chatgpt-nube/venta-premium`.
- Base: `origin/producto-nexora` `23af0d71e221686af0a6acbfafcf45e953cd405b`.
- Datos: solo demostración ficticia; no se consultó API, base de datos ni producción.

## Archivos

| Archivo                              | Uso                                               | SHA-256                                                            |
| ------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------ |
| `venta-premium-390.png`              | Héroe y tablero móvil, 390×844                    | `3a378978f1f3dcb109e6f24153811b0cb46a088189983a77bdc75075ddaf43e2` |
| `venta-premium-390-planes.png`       | Cuatro planes en móvil                            | `60efbc2fffef6829128f8f2b550e3c49c3c21fd1bcb2d2ff7424bab0e0ff3b81` |
| `venta-premium-390-paquetes-ia.png`  | Paquetes IA en móvil                              | `bdb855bb660db9521b308e5afa664b559c676650fd4f89432ac59e4ac39bd188` |
| `venta-premium-390-pagos.png`        | Formas de pago en móvil                           | `4c34c3e363e3a100959788c77aaf7a4dcf871cb32a825916b8202692a79f1b3b` |
| `venta-premium-390-whatsapp.png`     | Momento en que aparece el WhatsApp flotante       | `bed1bdf7d63ded9efe7b4413629410507d8d1ca3906e7755ef04a3b0bf8b41b6` |
| `venta-premium-1366.png`             | Héroe y tablero de escritorio, 1366×940           | `52491f1827cc88b149947b11085bbaf8ab4c82da2903846aff2352445ea30bd3` |
| `venta-premium-1366-planes.png`      | Cuatro planes en escritorio                       | `b056fe974a5acb5fc5e0061e0483d4f0884e6d12ca1b64c6925502bdd97c6fea` |
| `venta-premium-1366-paquetes-ia.png` | Paquetes IA en escritorio                         | `a2f6bb178134b0b0f6c572d911187976732ce0275feb110df08018a50bdca668` |
| `venta-premium-1366-pagos.png`       | Formas de pago en escritorio                      | `477af879724c93f3d8fa5bb37fd29754bbdff338e9c37cec8cb99f4d15d2207f` |
| `venta-premium-motion.webm`          | Entrada, parallax y recorrido corto por secciones | `1b0df29e39a643c13d70e0b34798f1c1f0fec70e34b0287d6b9ff887f31d279f` |

Las capturas se generaron desde la compilación local con `node scripts/capturar-venta-premium.mjs`. La revisión visual confirmó que las tres métricas quedan debajo del tablero, sin cubrirlo ni heredar un segundo borde; la fuente del tablero permanece nítida en 390 y 1366. El WhatsApp flotante está documentado en móvil, que es donde el diseño lo habilita; en escritorio permanece oculto deliberadamente.

## Comprobaciones

- 390×844 y 1366×940: sin desborde horizontal; la regresión de navegador comprueba además que el bloque de métricas comienza después del borde inferior del tablero.
- Playwright: 2/2 en Chromium, usando exclusivamente la compilación local y bloqueando solicitudes externas.
- Español/inglés: recorrido de tres pasos, planes, IA, pagos y FAQ con pares de texto.
- Movimiento reducido: sin animaciones, parallax, transiciones ni scroll suave.
- Carga inicial estática a 1×: 112,031 bytes para HTML, CSS, JS y tablero 960 px; debajo del límite de 600 KB. Las fuentes 1920/2880 se eligen por `srcset`; `og.png` no forma parte del primer pantallazo.
- Regresión premium: 7/7; el caso nuevo falló antes al encontrar `position: absolute` y pasa con el bloque en flujo normal y el selector directo `> span`.

## Límites

- La medición visual es local y no certifica TTFB/LCP de Render. La puerta sigue siendo CI verde sobre el SHA final y revisión de N1 antes de publicar.
- No se hizo merge, despliegue, acceso a Render, API, base de datos, cobros ni datos reales.
