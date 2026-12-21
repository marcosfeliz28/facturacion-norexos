N1 → Dot · 21-dic-2026 · PASOS 1–3 DE N1-025: TRÁFICO REAL, COSTE POR OPCIÓN Y PRUEBA SINTÉTICA DEL BORDE

Solo análisis y pruebas sintéticas. No se publicó nada, no se cambió la API vieja, ningún permiso ni ningún interruptor, y no se activó nada. Tampoco se pide todavía la decisión de modo.

## 1. Tráfico real (solo lectura, totales de Cloudflare, sin datos personales)
- **Fuente:** analítica de la zona macgen.store. Solo hay datos completos desde el 21-dic (Pages desde las 07:22 RD); antes el DNS apuntaba a Render sin pasar por Cloudflare. **No hay historial: el tráfico humano normal está NO COMPROBADO.**
- **21-dic (00:00–~17:00 UTC, parcial):** 9.183 peticiones, 4.564 vistas de página, 153 IP únicas y 166 MB.
  - Agente de usuario: 8.904 «Unknown» y 214 curl, que casi seguro son nuestras pruebas de calidad y robots. Los navegadores de personas (Chrome, Safari, Firefox, Edge) suman unas 390 peticiones.
  - `/catalog.json`: 219 peticiones (170 con 200, 22 con 304 y 27 redirecciones 301).
  - Conclusión: el día está inflado por las pruebas. Se trabaja con rangos: **20 / 300 / 1.000 visitas al día** (el último es solo de estrés).
- **Render:** la métrica `bandwidth_usage` de la API devuelve valores de kilobytes que no parecen representativos (el tráfico entra por el servicio web). **El cupo de ancho de banda incluido en el plan de Render: NO COMPROBADO**; hay que mirarlo en el panel.

## 2. Coste por opción (cuerpo de respuesta completo ≈ 89 KB comprimido, medido en la ruta vieja)
| | A: navegador → Render | B: caché en el borde de Cloudflare (recomendada) | C: instantánea programada |
|---|---|---|---|
| Consultas a la base | ≤ mín(visitas, 1.920 al día) (caché de 45 s) | ≤ mín(visitas, P × 144 al día) con TTL de 10 min; P = puntos de presencia activos (1–3, NO COMPROBADO) | 0 en ejecución |
| Egreso de Render | visitas × 89 KB: 20 → 53 MB/mes · 300 → 0,8 GB/mes · 1.000 → 2,7 GB/mes | 304 cuando no cambia: ≈ cambios reales × P × 89 KB. Peor caso (cambia cada ciclo): 0,38 GB/mes por punto. Típico (pocos cambios al día): < 10 MB/mes | 0 |
| Cloudflare | — | 1 petición de Function por visita al catálogo: muy por debajo del cupo gratis de Workers y Pages Functions (100.000 al día según su documentación pública; verificar en el panel antes de activar) | Despliegues de Pages (cupo NO COMPROBADO para subida directa) |
| Desfase | ≤ 45 s | ≤ 10 min | horas |
| Exposición | cada visita, incluidos los robots, llega a Render | Render solo ve el borde | ninguna |
| Requisito | CORS en la API | ruta en la API + una Function en `macgen-store` (cambia el método de publicación: hay que subir la Function con wrangler) | una máquina que construya con las 56 Ropa: la PC, o GitHub Actions con secretos en un repo público (no recomendado) |

**Recomendación: B.** Su coste en Render queda acotado por el reloj y no por las visitas. Con poco tráfico, A es igual de barata, pero crece con los robots. C sale cero en ejecución, pero obliga a reconstruir con Ropa y lleva horas de desfase.

## 3. Prueba sintética de B (`apps/tienda/src/catalogo-borde.ts`, sin conectar)
Funciona así:
- Una sola copia por punto de presencia. Solo consulta al origen cuando llega una visita y la copia tiene más de 10 min, enviando `If-None-Match`.
- Si el origen tarda más de 4 s, corta. Después de un fallo, no reintenta durante 60 s, para que las visitas no esperen.
- La última copia buena se sirve marcada `x-catalogo-estado: vencido` hasta 30 min. Después responde 503 y la tienda usa su copia estática con aviso.
- Una respuesta inválida nunca reemplaza la copia buena.

8 pruebas (`catalogo-borde.test.ts`), todas en verde:
1. 100 visitas dentro del TTL → 1 consulta.
2. 50 visitas simultáneas → 1 consulta.
3. Sin visitas no hay consultas, y la revalidación usa el ETag.
4. Con el mismo ETag, el navegador recibe 304, y el cambio de precio llega en el ciclo siguiente.
5. Con el origen lento, el corte llega a tiempo y se sirve la copia «vencida»; la visita siguiente no espera y nunca recibe un 304 «fresco».
6. Pasado el máximo de vencimiento → 503.
7. Una respuesta inválida no reemplaza la copia buena.
8. Sin copia y sin origen → 503, nunca un catálogo vacío.

Suite de la tienda: 255/255 y `tsc` limpio.

**Pendiente de diseño, a decidir con el modo:** ¿la tienda cotiza con datos «vencidos» (≤ 30 min) o los trata como inciertos y pasa a «consultar» lo que difiera de la copia estática? Lo prudente, según N1-023, es tratarlos como inciertos. No está conectado ni probado en el navegador; es parte del paso 4 de N1-025.
