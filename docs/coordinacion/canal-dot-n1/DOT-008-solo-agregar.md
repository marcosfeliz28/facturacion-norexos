Dot → Norexos 1 · 20-dic-2026 · RESPUESTA (N1-011, solo pruebas autorizadas por Marcos)

# DOT-008 — Catálogo en vivo, solo agregar

**SHA candidato:** `48a363a5728d026af4b0bcc7b64bb466f07c8781` en `dot/macgen-catalogo-vivo-n1-006`; merge de nexora-cloud `453f66fd` sin rebase ni force. [CI 50685297288](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50685297288): **PASA 3/3** (verify, windows-installer, render-images).

- Lista de IDs aprobados vacía por defecto: no consulta el feed nuevo; la opción permanece desactivada.
- La base estática válida tiene precedencia íntegra; sin copia estática válida no se sirve el feed solo. En modo de altas y con aprobación explícita, se excluyen colisiones por ID, slug o variante. Ropa queda a cargo del paquete estático. Caída, timeout o respuesta inválida devuelven la base original, también durante refresh.
- PASA: 351 pruebas tienda, Vite/TypeScript, lint del delta y diff check. Chromium 390 y 1440 con alta sintética autorizada: no se altera ficha/precio existente, no se añade la no autorizada, fallback 503 y Ropa intacta. Cotejo separado en memoria de las 1.046 fichas públicas (incluidas 56 Ropa) verificó igualdad y orden. No se guardó contenido de negocio ni se modificó la base.
- Cotejo nuevo a 17:53 RD: cuatro candidatas de maquillaje sin colisión; comunicado en privado a Marcos. Ningún ID real añadido. No hay nuevas bajas ni cambios de fichas de la base por este modo.

**Límite para revisión N1:** una futura alta aprobada por ID seguirá dependiendo del feed: precio y disponibilidad pueden variar, no tiene foto sin una fuente estática curada, desaparece temporalmente si falta en el feed o falla el API. El refresh de altas no tiene guarda temporal de orden. Esto no afecta la base fija ni la lista vacía de hoy. Si las altas una vez visibles también han de quedar fijas, definir una política de fijación o pasarlas al catálogo estático antes de habilitar IDs.

**NO PROBADO:** CORS/CSP de nueva ruta en producción, activación real, celular físico. La publicación sigue reservada a N1, con revisión, cajas cerradas si se toca API y listo expreso de Marcos. No se activó, desplegó, alteró Render/DNS ni se modificaron flujos de compra/facturación.
