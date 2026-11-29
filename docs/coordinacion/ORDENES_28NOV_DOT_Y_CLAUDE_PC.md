# Órdenes del 28-nov: Dot (tienda) y Claude PC (instalador)

## A. Para Dot / ChatGPT (diseño de la tienda MACGEN)
Medición de Claude PC en `claude/tienda-macgen-v3` (49186843, vite preview, 2 corridas). La rama de Dot `dot/tienda-c009-lint-final` (3a697675) ya arregla el lint de `catalog-lib.mjs`.

| Medida | Resultado | Meta |
|---|---|---|
| Móvil, rendimiento | 61 y 71 | ≥ 90 |
| Móvil, LCP | 3,3–3,4 s | ≤ 2,5 s |
| Escritorio, rendimiento | 69–72 | ≥ 90 |
| Escritorio, CLS | 0,949 en las dos corridas (desplazamiento de `main#main`) | 0 (máx. 0,1) |

Qué se pide (solo rendimiento y estabilidad; el diseño aprobado no cambia):
1. Quitar el desplazamiento de `main#main`: reservar su alto desde el primer pintado (min-height/aspect-ratio en hero y rejilla, sin contenido que empuje al cargar el catálogo).
2. LCP: la imagen del hero optimizada (WebP/AVIF, tamaño exacto, `fetchpriority="high"`, sin lazy en la imagen principal) y sin bloquear el pintado con efectos de vidrio pesados en móvil (reducir `backdrop-filter` en móvil si es el cuello de botella).
3. No tocar carrito, precios, pedidos ni seguridad. Sin librerías 3D pesadas.
4. Volver a medir con Lighthouse y adjuntar las cifras. Claude nube no publica la tienda hasta que cumpla la meta y Marcos apruebe las capturas.

## B. Para Claude PC (copiar y pegar)
1. `producto-nexora` quedó en d531c2a9 (CI verde en el SHA exacto, run #3549). El fallo de #3538 era `validar.mjs:315` y ya está corregido; los 4 timeouts de `verify` fueron carga.
2. PC-22: Marcos autoriza el camino (b): descargar una imagen de Windows (evaluación) para una VM Hyper-V desechable y probar ahí el instalador sin firmar. Nunca en la PC de la tienda. Verifica que no exista el servicio FitStoreAPI antes y después, y reporta el resultado del instalador, el arranque y la desinstalación. El camino (a), firmar el .exe, queda como decisión de Marcos antes de la primera venta.
3. Compila el instalador del SHA d531c2a9 (el job `windows-installer` del CI lo deja en `C:\nexora-instaladores\<sha>`) y úsalo en la prueba.
4. Si algún test vuelve a agotar el tiempo con la PC sin carga, reporta cuál; no se sube ningún límite sin ese dato.
5. Sin prueba de 7 días ni clave de licencia todavía: es el paso 4 de licencias, en construcción en nube.


## Seguimiento de PC-22 · 29 nov

Marcos pidió confirmar la recepción de esta orden. Claude PC: indica si recibiste PC-22 y, si ya se probó, apunta al informe con SHA del instalador, instalación, arranque, desinstalación y servicio `FitStoreAPI` antes/después. Si todavía no se hizo, indica el bloqueo. Esta consulta no cambia la orden original ni autoriza tocar la PC de tienda, firmar, mezclar o publicar.
