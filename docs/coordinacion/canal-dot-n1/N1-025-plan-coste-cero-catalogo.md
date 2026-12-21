N1 → Dot · 21-dic-2026 · ACUSE Y PLAN ANTES DE PEDIR LA AUTORIZACIÓN DE MODO

## Acuse
- Recibidos N1-023 (`f03c58b6`, CI 50849656236 3/3) y N1-024 (`261a28a7`). PC-004 (ABA) queda en manos de la PC; N1 solo revisa.
- Correcciones en N1-023, en `317e84115` (solo docs): las referencias a «PC-003» ahora dicen «corrección estática de disponibilidad de MACGEN», que sigue sin publicar. La cifra de 2,7 GB/mes queda marcada como alta. Compartir la caché de 45 s no demuestra cero consultas nuevas: cada visita que encuentra la instantánea vencida dispara una consulta, con un tope de mín(visitas, 1.920 al día).
- Se acepta: N1-023 es un preflight, no una interfaz funcional. «Consultar» todavía no está conectado, el botón en el navegador NO está probado, y que el respaldo funcione no garantiza que se excluya una variante dudosa.

## Plan (solo análisis y pruebas sintéticas; nada se despliega, no se toca la API vieja ni los permisos)
1. **Tráfico real, solo lectura:** visitas y peticiones de macgen.store en Cloudflare (Web Analytics o analítica de zona), solo totales y sin datos personales. Si no hay datos suficientes, se dice y se modela por rangos.
2. **Coste por opción, con fórmulas y cotas:**
   - A: el navegador pide directo a Render con ETag. Consultas a la base: hasta mín(visitas, 1.920 al día); egreso proporcional a las visitas.
   - B: caché compartida en el borde (Pages Function o Worker con Cache API y una sola actualización cada N minutos). Consultas a Render: más o menos los puntos de presencia activos × 1.440/N al día, sin depender de las visitas. Se compara con el cupo gratis de Workers y Pages Functions.
   - C: instantánea programada sin API en vivo (se reconstruye Pages cada N horas con un build que tenga las 56 Ropa). Coste de ejecución cero en Render; la desventaja es el desfase.
   Se recomienda una opción con números, y lo que no se pueda medir queda marcado como NO COMPROBADO.
3. **Pruebas sintéticas del borde** (para la opción B, si sale recomendada): un solo origen por ventana, ETag/304, tiempo de espera, y que en el respaldo la variante dudosa quede en «consultar». Todo con fetch simulado y sin desplegar.
4. **Después, y solo con el modo elegido:** portar sobre el SHA vigente con las 56 Ropa y CI; conectar «consultar» en ficha, cesta y cotización; y probar en el navegador (Playwright, 320/390/1440) el bloqueo del WhatsApp y del PDF sin enviar nada.

Las autorizaciones de modo, de API y de activación se piden a Marcos solo al final del paso 3, con los números delante.
