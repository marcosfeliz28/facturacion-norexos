# Evidencia de `/venta/` premium — 22-nov-2026

- Rama: `chatgpt-nube/venta-premium`.
- Base: `origin/producto-nexora` `23af0d71e221686af0a6acbfafcf45e953cd405b`.
- Datos: solo demostración ficticia; no se consultó API, base de datos ni producción.

## Archivos

| Archivo                     | Uso                                               | SHA-256                                                            |
| --------------------------- | ------------------------------------------------- | ------------------------------------------------------------------ |
| `venta-premium-390.png`     | Primer pantallazo móvil, 390×844                  | `f250a7cdb9ac782f8999c53b9b3d2a41fe8e2b7dc3f0225a385a6c1a642e061e` |
| `venta-premium-1366.png`    | Primer pantallazo de escritorio, 1366×940         | `27d04ed2f01326349775ce8605f798915c3c74443de27ba0a973b60ce296b903` |
| `venta-premium-motion.webm` | Entrada, parallax y recorrido corto por secciones | `82baa6865866b8886b5eef941103ae39e4c524bd474f855e857993d672f0af7e` |

Las capturas se generaron desde la compilación local con `node scripts/capturar-venta-premium.mjs`. Se revisaron visualmente las dos PNG: el tablero usa la fuente HD adecuada, no tiene recuadro de foco y el WhatsApp flotante no aparece sobre el héroe.

## Comprobaciones

- 390×844 y 1366×940: sin desborde horizontal; Playwright 2/2.
- Español/inglés: recorrido de tres pasos, planes, IA, pagos y FAQ con pares de texto.
- Movimiento reducido: sin animaciones, parallax, transiciones ni scroll suave.
- Carga inicial estática a 1×: 112,031 bytes para HTML, CSS, JS y tablero 960 px; debajo del límite de 600 KB. Las fuentes 1920/2880 se eligen por `srcset`; `og.png` no forma parte del primer pantallazo.
- Regresión premium: 6/6; guardas de `/venta/`: 25/25 en el conjunto focal.

## Límites

- La medición visual es local y no certifica TTFB/LCP de Render. La puerta sigue siendo CI verde sobre el SHA final y revisión de N1 antes de publicar.
- No se hizo merge, despliegue, acceso a Render, API, base de datos, cobros ni datos reales.
