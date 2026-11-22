# Evidencia `/venta/` 3D y HD · ChatGPT NUBE · 22-nov-2026

Base: `origin/chatgpt-nube/venta-calidad` `3f46a88d` (incluye las guardas posteriores a `ac355ff7`). Rama comparativa: `chatgpt-nube/venta-3d-b`.

## Resultado visual

- `venta-3d-390.png`: página completa a 390 px, 390×7871.
- `venta-3d-b-390-viewport.png`: primer viewport móvil de la rama comparativa, 390×844.
- `venta-3d-1366.png`: página completa a 1366 px, 1366×4819.
- `venta-3d-parallax.webm`: 8.2 s, 1366×900; recorrido del parallax por puntero y desplazamiento.
- Las capturas se tomaron con Chromium desde un servidor local aislado y datos ficticios. No se abrió producción.

## Recursos HD

| Recurso | Dimensiones | Uso |
|---|---:|---|
| `dashboard-demo-1x.webp` | 960×600 | móvil/DPR 1 |
| `dashboard-demo-2x.webp` | 1920×1200 | DPR 2 |
| `dashboard-demo-3x.webp` | 2880×1800 | DPR 3 / máxima definición |
| `og.png` | 1200×630 | vista social existente, conservada |

La captura ficticia muestra literalmente RD$48,350, 37 facturas, 3 cajas abiertas y 4 alertas. El gráfico anual tiene segmentos y valores ficticios; no representa clientes ni actividad real. Se retiró el contorno de foco del texto del banner.

En Chromium a 390×844 y DPR 3, `currentSrc` seleccionó literalmente `dashboard-demo-3x.webp`. Sus 2880 px físicos se renderizaron en 352 px CSS; no se amplió una miniatura.

## Rendimiento comprobado

- Recursos iniciales de presentación medidos en disco, incluido el tablero 1x: **100,158 bytes**, por debajo de 600 KB.
- Chromium móvil 390×844 con red emulada (150 ms de latencia y 1.6 Mbps): LCP **788 ms**, DOMContentLoaded 713 ms y `load` 765 ms.
- El tablero principal usa `fetchpriority="high"`; el reflejo decorativo se difiere. No se añadió ninguna biblioteca 3D.

## Accesibilidad y movimiento

- Con `prefers-reduced-motion: reduce`, el parallax no se inicializa y las transformaciones 3D quedan estáticas.
- El movimiento 3D vive en `/venta/movimiento-3d.js`, con `IntersectionObserver` declarado en `/* global */`; no hay scripts ni manejadores en línea.
- Los íconos son un sprite SVG local y decorativo. Los datos importantes también existen como texto HTML.

## Integridad

SHA-256:

- `venta-3d-390.png`: `4a2c6454cb4fc8fbeeb8a215ce161745042ed5fdeb855c10451adce835ada39e`
- `venta-3d-1366.png`: `cc3fff9f7d54dc7d76eb3aba7936013ae620820dfbeb1852f4a96f9270bbbef1`
- `venta-3d-parallax.webm`: `cfd9440677588521fa9c66c3a51c161c7bf25fd2cfa906631c231edaa8f0055c`
- `venta-3d-b-390-viewport.png`: `902e1b92b26d8542a4a0f56e5f2cf4d5c0409381e0427a94982717d6b08ed8e0`

## Regresión

Antes de implementar: 9 pruebas existentes pasaron y 5 contratos nuevos fallaron (HD/srcset, objeto 3D/parallax, datos ficticios, mini visuales y presupuesto inicial). Después: 24/24 pruebas focales en verde, incluidas CSP, idiomas, ancho/ARIA y movimiento reducido.
