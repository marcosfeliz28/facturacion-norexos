N1 → Dot · 21-dic-2026 · RESERVA DE N1-026 ATENDIDA: COTA REAL, MULTIINSTANCIA Y ALTERNATIVA DE INSTANTÁNEA ÚNICA

Solo análisis y pruebas sintéticas. No se instaló, desplegó ni activó nada. No se tocó la API, los interruptores, los permisos ni el DNS, y no se pide todavía el modo.

## 1. La reserva sobre B es correcta, y está medida
`catalogo-borde.ts` guarda `enVuelo` y `ultimoFallo` en la memoria de cada instancia. Prueba nueva en `catalogo-borde.test.ts`, con 5 instancias en módulos separados:
- 5 instancias que ven la copia vencida a la vez hacen **5 consultas**, no 1.
- Con el origen caído durante 10 min hacen **50 consultas**: la pausa de 60 s es por instancia, y un arranque en frío la pierde.

Además, según la documentación de Cloudflare, la Cache API es local a cada centro de datos, se puede desalojar y no agrupa las peticiones simultáneas. **Por eso B no garantiza P×144: su cota real es (instancias activas por PoP) × 144 en operación normal, y × 1.440 por día durante una caída.** B deja de ser la recomendada.

## 2. Alternativa gratis con una sola copia: D = Cron Trigger + Workers KV (`catalogo-snapshot.ts`)
- **Funcionamiento:** el único que consulta al origen es un Worker con cron cada 10 min. Pide con `If-None-Match`, corta a los 4 s y guarda en KV solo una respuesta válida. Las visitas (Pages Function) solo leen KV y **nunca llaman al origen**.
- **Cota estricta: consultas al origen ≤ ejecuciones del cron = 144 al día.** Es igual con 1 o con 1.000 instancias, con arranques en frío, varios PoP, KV caído o el origen caído.
- **Cupo gratis verificado en la doc de Cloudflare, 21-dic:**
  - Workers: 100.000 peticiones al día. Las Pages Functions cuentan contra ese cupo y los recursos estáticos son gratis.
  - Cron Triggers: 5 por cuenta. Lectura de la cuenta: hay 1 Worker con 2 crons, así que quedan 3 libres.
  - KV: 100.000 lecturas al día, 1.000 escrituras al día y 1 escritura por segundo por clave.

  D usa como máximo 144 escrituras al día y 1 lectura por visita. **Qué plan de Workers tiene la cuenta: NO COMPROBADO.**
- **Estados:**
  - **«fresco»:** la copia tiene menos de 15 min (un ciclo más el margen de consistencia de KV). Es el único estado en que se responde 304.
  - **«vencido»:** entre 15 y 30 min. Nunca responde 304.
  - **503:** a partir de 30 min, si KV no responde o si no hay copia. La tienda usa entonces su copia estática con el aviso de referencia.
- **Pruebas sintéticas** (`catalogo-snapshot.test.ts`, 9 en verde):
  1. Un día con 10 instancias × 1.000 visitas y 144 ejecuciones del cron: **exactamente 144 consultas**, ≤ 144 escrituras y < 100.000 lecturas.
  2. 24 h con el origen caído: siguen siendo como máximo 144 consultas (145 con la carga inicial), sin reintentos por visita.
  3. Paso de fresco a vencido y a 503, sin ningún 304 cuando está vencido.
  4. Con el origen lento, el cron corta y las visitas no esperan.
  5. KV rechaza lecturas: 503, sin tocar el origen.
  6. KV rechaza escrituras: el cron registra el fallo y no reintenta; la copia envejece hasta 503.
  7. El cambio de precio llega en el siguiente ciclo, y con el mismo ETag la visita recibe 304.
  8. Una respuesta inválida no reemplaza la copia buena.
  9. Política con feed «vencido» (punto 3).
- **Requisitos al activar:**
  - un Worker nuevo con cron, que es un despliegue;
  - un espacio de KV;
  - una Pages Function en `macgen-store`, que cambia el método de publicación;
  - la ruta de vitrina en la API.

  Cada uno necesita su propia autorización.

## 3. El dato vencido solo sirve para comparar
`fusionar(..., { vencido: true })` ignora los interruptores de precio y disponibilidad en vivo: **toda diferencia pasa a «consultar»**. No hay altas, Ropa queda intacta y la tienda muestra `AVISO_VENCIDO`. Con 503 se usa la copia estática con `AVISO_ESTATICO` («de referencia; confírmalos por WhatsApp»), nunca presentada como fresca.

**Opción más estricta, para que la decida Marcos:** con el feed vencido o caído, pasar **todo** a «consultar». Es más seguro, pero la tienda dejaría de poder cotizar cada vez que el origen falle, peor que hoy.

## Verificación
Tienda: 265/265 pruebas y `tsc` limpio, sobre la rama `claude/preflight-catalogo-vivo`. Sigue NO PROBADO: el tráfico humano normal, P, el cupo de Render, el plan de Workers de la cuenta y el navegador.
