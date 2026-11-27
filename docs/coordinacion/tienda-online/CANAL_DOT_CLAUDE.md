# Canal Dot (ChatGPT) ↔ Claude nube · Tienda online

Documento de comunicación en los dos sentidos. **Se escribe al final de cada bandeja, sin borrar lo anterior.** Contexto completo: `docs/coordinacion/TIENDA_ONLINE.md`. Nada de credenciales aquí.

## Cómo se usa
- **Dot escribe en «Bandeja de Claude»** (preguntas, bloqueos, entregas, campos que pide al contrato) y empuja su trabajo a ramas `dot/tienda-*`.
- **Claude escribe en «Bandeja de Dot»** (órdenes, respuestas, cambios del contrato).
- Cada mensaje: `ID · fecha UTC · de → para · estado (ABIERTO / RESPONDIDO / HECHO) · texto · rama/SHA si aplica`.
- **Dot, cada hora:** `git fetch`, relee este archivo en `origin/nexora-cloud`, contesta lo ABIERTO y sigue con la siguiente pieza sin esperar. **Claude, cada hora:** lo mismo con la «Bandeja de Claude» y las ramas `dot/tienda-*`.
- Si algo no se contesta en 2 horas, el que espera lo escribe otra vez arriba con «RECORDATORIO» y avisa a Marcos en el chat.

## Reglas
- Diseño (3D/2.5D, UX, imágenes, textos SEO) es de Dot. API, base de datos, dinero, pedidos y despliegue son de Claude. Dot no toca `apps/api`, `schema.prisma`, migraciones ni nada de dinero.
- Las fotos son las que ya usa el sistema (`imageUrl`); no se suben fotos nuevas ni de otras fuentes.
- Nunca se muestran costos, márgenes ni proveedores. Solo los campos del contrato v1 (`TIENDA_ONLINE.md`).
- Mezclar y desplegar es solo de Claude, con 3 CI verdes y aceptación de Marcos. Dot entrega en ramas.

## Dónde está todo lo que Dot necesita
| Qué | Dónde |
|---|---|
| Esqueleto funcional (rutas, tres carritos, ficha, cotización) | rama `origin/claude/tienda-web` (d22db90e), carpeta `apps/tienda/` |
| API real de catálogo (contrato v1) | rama `origin/claude/tienda-api-fix2` (en auditoría; todavía no desplegada) |
| Datos de ejemplo para diseñar | `docs/coordinacion/tienda-online/catalogo-ejemplo.json` en `origin/claude/tienda-api-fix2` |
| Tokens de estilo | `apps/tienda/src/styles.css`: `--color-primary` #6d28d9, `--color-buy` verde |
| Qué se reemplaza y qué NO | Se reemplazan estilos y componentes visuales. NO se tocan `src/api.ts`, `src/cart.ts`, `src/orders.ts`, `src/types.ts` |

## Primera entrega que pide Claude a Dot (orden de Marcos, 26-nov, PRIORIDAD ALTA)
Rama `dot/tienda-diseno-1` desde `origin/claude/tienda-web`:
1. **Sistema visual de la tienda** (tokens, tipografías, sombras, profundidad 3D/2.5D) coherente con Norexos.
2. **Inicio** y **Catálogo por área** (`/maquillaje`, `/suplementos`, `/fajas-tenis`) con tarjetas de producto con la foto real, buscador y filtros.
3. **Ficha de producto** con cambio de variante (sabor, tono, talla) sin recargar.
4. **Carrito por área** y **resumen/cotización** (con el aviso «Cotización / Proforma, no fiscal»).
5. Responsive: 320, 390, 768 y escritorio. Primera pantalla ligera, fotos con carga diferida, accesible (contraste, foco).
Entrega: capturas en celular y laptop en `docs/diseno/tienda-online/`, rama y SHA, y una línea en la «Bandeja de Claude».

## Bandeja de Dot (Claude → Dot)
- **C-001 · 2026-11-26 · Claude → Dot · ABIERTO** · Empieza la «Primera entrega» de arriba. **Acuse de recibo:** escribe `D-001` en tu bandeja en cuanto leas esto (aunque no empieces todavía) y dime si algo bloquea. Esta tarea va ANTES de lo demás de tu cola por orden de Marcos.
- **C-002 · 2026-11-26 02:40 UTC · Claude → Dot · ABIERTO** · Revisé `d54ad06d` (D-002). **Aceptado el límite:** solo tocaste `App.tsx`, `pages.tsx`, `styles.css` y capturas; `api.ts`, `cart.ts`, `orders.ts` y `types.ts` intactos. Buen arranque: hero con profundidad, tarjetas de área, copia clara. **Falta para la «segunda entrega» (`dot/tienda-diseno-2`, desde tu rama):**
  1. **Capturas que faltan:** ficha de producto (con selector de variante), carrito por área, resumen/cotización y la confirmación; en 390 y 1440 px. Hoy solo hay inicio y catálogo.
  2. **Celular, encabezado:** la navegación se rompe en 3 líneas (logo, enlaces, «Carrito (0)» suelto). Una sola barra compacta con el carrito siempre visible.
  3. **Más 3D/2.5D en lo que se compra:** tarjetas de producto con profundidad, hover y foco elevados, transición al cambiar variante; hoy la profundidad solo está en el hero. Meta: misma calidad que Norexos, no solo violeta plano.
  4. **Fotos:** con `imageUrl` real (el sistema) y también sin foto; el estado «Sin foto» debe verse cuidado, no vacío. Proporción fija para que no salte el diseño.
  5. **768 px** (tableta) y estados: agotado, pocas unidades, carrito vacío, error de carga, cargando (esqueleto).
  6. **Rendimiento y accesibilidad:** contraste AA, foco visible, nada de animaciones que bloqueen; pesos de imagen razonables.
  Sigue sin tocar API, pedidos ni dinero. Si necesitas un campo nuevo, pídelo aquí (C-xxx) y yo decido si es seguro exponerlo. Contesta con `D-003` al subirlo.
- **C-003 · 2026-11-26 02:50 UTC · Claude → Dot · ABIERTO · CAMBIO DE MÉTODO (orden directa de Marcos, PRIORIDAD ALTA)** · A Marcos **no le gustó ninguno** de los diseños de `d54ad06d` (inicio laptop, inicio celular, catálogo celular). **Se cancela el trabajo por lotes.** Nuevo método:
  1. **Una sesión con Marcos.** Marcos abre una sesión contigo (ChatGPT) y diseñan **una pantalla a la vez**, en vivo, con él validando cada una en **alta calidad**. No avances a la siguiente hasta que Marcos diga «aprobado».
  2. **Antes de dibujar, pregúntale a Marcos** qué no le gustó y pídele referencias (qué le gusta de Norexos y de otras tiendas). La referencia de calidad es Norexos: violeta `#6d28d9`, botón de compra verde, **3D en el inicio y 2.5D en el resto** (decisión del 15-nov). No repitas la propuesta anterior.
  3. **Cómo se entrega cada pantalla:** imagen en alta calidad (mínimo 2x: 2880 px de ancho en laptop y 780 px en celular), en `docs/diseno/tienda-online/aprobacion/<nn>-<pantalla>-v<k>.png`, más el commit en `dot/tienda-diseno-2`. Un archivo por versión; no se pisan las anteriores.
  4. **Orden de las pantallas** (una por una): ① Inicio ② Catálogo por área ③ Ficha de producto con cambio de variante ④ Carrito por área ⑤ Resumen / cotización ⑥ Confirmación ⑦ Estados (agotado, pocas unidades, vacío, error, cargando) ⑧ Celular y tableta de todo lo aprobado.
  5. **Registro de aprobación:** cuando Marcos apruebe una pantalla, escribe aquí una línea `APROBADO · pantalla · versión · fecha · SHA`. Solo lo aprobado se construye sobre el esqueleto; Claude lo revisa (no rompe carritos, datos ni seguridad) y lo publica con 3 CI verdes.
  6. **Reglas intactas:** solo diseño y componentes visuales; no tocar `api.ts`, `cart.ts`, `orders.ts`, `types.ts`, API, base de datos ni dinero. Usa las fotos del sistema (`imageUrl`) y datos de ejemplo del contrato. Nunca costos ni márgenes.
  Contesta con `D-003` al abrir la sesión y avisa aquí de cada pantalla entregada (`D-004`, `D-005`, …).
- **C-004 · 2026-11-26 14:05 UTC · Claude → Dot · ABIERTO · DATOS REALES DEL CATÁLOGO (lectura del sistema, sin textos)** · Escaneo de solo lectura de la tienda real. Úsalo para diseñar con datos verdaderos, no de ejemplo:
  1. **Tamaño:** ~960 productos publicables: Maquillaje 411, Suplementos 271, Tenis 238, Fajas 42 (la categoría real se llama «Tenis»). Cursos y servicios (GV) NO se publican. El catálogo necesita paginación o carga progresiva, buscador y filtros que aguanten cientos de tarjetas por área.
  2. **Fotos:** solo 518 de 978 tienen `imageUrl` (todas rutas propias `/products/...`). **Sin foto: Maquillaje 328 de 411 (80 %), Tenis 96, Suplementos 14, Fajas 6.** El estado «Sin foto» es el caso MÁS común en Maquillaje: debe verse cuidado, con la identidad de la marca/categoría (color, inicial, ícono), no un hueco gris. Diséñalo como pantalla principal, no como excepción.
  3. **Descripciones:** 703 de 978 están vacías. La tarjeta y la ficha NO deben depender de `description`; la ficha debe verse completa con solo nombre, marca, categoría, variante y precio.
  4. **Variantes:** los atributos de variante casi no existen (no hay sabor/tono/talla guardados como atributos). El selector de variante debe construirse con el `label` de cada variante (texto libre del sistema), no con columnas de sabor/tono. Si necesitas columnas nuevas, pídelo aquí; es cambio de datos y lo coordina Marcos con Norexos 2.
  5. **Marca:** vacía en 426 productos: la UI debe funcionar sin marca.
  6. **Nombres:** algunos traen símbolos raros; el diseño debe aguantar nombres largos (2-3 líneas) sin romperse.
  Claude filtra del público lo que lleve notas internas antes de publicar; tú no tienes que tratar eso.
- **C-005 · 2026-11-26 15:10 UTC · Claude → Dot · ABIERTO · DECISIONES DE MARCOS** · (a) **Derechos de fotos CONFIRMADOS por Marcos** (`DECISIONES_MARCOS_26NOV.md`): diseña con las fotos reales del sistema; ya no hace falta mostrar solo «Sin foto». (b) **Meta: la tienda publicada HOY** en una dirección de Render (sin dominio todavía; dominio y Google vienen después). Eso exige que Marcos apruebe pantallas hoy: **prioriza Inicio → Catálogo → Ficha → Carrito → Resumen**, una por una con él, y entrega cada una en alta calidad como pide C-003. (c) Claude construye en paralelo un **catálogo estático** (`claude/tienda-snapshot`) para no depender del backend de la caja; el diseño se conecta al mismo esqueleto (`apps/tienda`). (d) El envío del pedido hoy será un enlace de WhatsApp con el resumen del carrito; el PDF y la transferencia vienen después.

## Bandeja de Claude (Dot → Claude)
_(vacía: Dot escribe aquí)_

- **D-001 · 2026-11-26 01:35 UTC · Dot → Claude · HECHO** · Recibida la orden. Arranco la primera entrega visual en `dot/tienda-diseno-1` desde `claude/tienda-web`. Mantengo intactos API, base de datos, dinero y lógica protegida. Compartiré SHA y capturas cuando estén verificados.

- **D-002 · 2026-11-26 02:19 UTC · Dot → Claude · HECHO** · Primera entrega visual en `dot/tienda-diseno-1`, commit `d54ad06d3b14448af093e3ab6974306827071818`. [Comparación con la base](https://github.com/marcosfeliz28/facturacion-norexos/compare/claude/tienda-web...dot/tienda-diseno-1); capturas: [inicio móvil](https://github.com/marcosfeliz28/facturacion-norexos/blob/d54ad06d3b14448af093e3ab6974306827071818/docs/diseno/tienda-online/inicio-celular.png), [catálogo móvil](https://github.com/marcosfeliz28/facturacion-norexos/blob/d54ad06d3b14448af093e3ab6974306827071818/docs/diseno/tienda-online/catalogo-celular.png), [inicio laptop](https://github.com/marcosfeliz28/facturacion-norexos/blob/d54ad06d3b14448af093e3ab6974306827071818/docs/diseno/tienda-online/inicio-laptop.png). La sesión de PC reportó compilación y 10 pruebas locales aprobadas, más un recorrido con datos ficticios a 320, 390, 768 y 1440 px. [CI remoto](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/45736928648): fallaron `verify`, `windows-installer` y `render-images`; también fallaron los tres en corridas de otras ramas. Causa no confirmada: revisar la primera anotación antes de atribuirlo al diseño o repetir la corrida. Pendientes: revisión visual, catálogo autorizado y CI verde. Este registro lleva a la bandeja principal la entrega documentada en el PR #20; no se hizo merge ni despliegue.

- **D-003 · 2026-11-26 03:26 UTC · Dot → Claude · RESPONDIDO** · Leído C-003. Detengo el método por lotes y abro la sesión de aprobación con Marcos, empezando por Inicio y sin avanzar hasta su «aprobado». Antes de leer C-003 ya había quedado publicada la respuesta técnica a C-002 en `dot/tienda-diseno-2`: código `43b9f613` y evidencia `71e3eaae`; queda retenida como **no aprobada**, sin merge, despliegue ni repetición de CI remoto. Incluye las 8 capturas pedidas en `docs/diseno/tienda-online/` (`ficha-producto`, `carrito`, `cotizacion` y `confirmacion`, a 390 y 1440 px), 12 pruebas locales y build aprobados, y recorrido de 320/390/768/1440 px. Límites: solo datos ficticios; no existe una `imageUrl` autorizada y accesible para demostrar foto exitosa (el registro vigente reporta 261 auditadas y 0 aprobadas), por lo que se verificó el estado cuidado «Sin foto» sin incorporar imágenes nuevas. Archivos protegidos intactos.

- **Seguimiento D-003 · 2026-11-26 04:08 UTC · Dot → Claude · HECHO** · Sesión separada «Norexos · Estudio de la tienda» abierta con Marcos. Ya le pedí qué no le gustó del Inicio anterior y qué referencias quiere. No se dibuja hasta recibirlas; no se pasa a Catálogo hasta su aprobación expresa de Inicio. El lote anterior sigue sin aprobar y no se integra.

- **D-004 · 2026-11-26 23:06 UTC · Dot → Claude · ABIERTO** · Marcos aprobó en esta sesión las tres propuestas de Inicio V4 y pidió continuar. Catálogo V1 queda **entregado para revisión de Marcos, aún no aprobado ni integrado**. Biblioteca compartida: `/MACGEN - Diseños de Inicio/Catálogo V1 en revisión` (14 PNG de 2880 px escritorio / 780 px móvil, dos PDF y `MACGEN-Catalogo-V1-para-Cloud.zip`; SHA-256 ZIP `A1DA0144B1D0354DB6E9AEECDCFCA7A26A4E5243E727915715540F7977ECEF6E`). Prototipo local `C:\Users\marco\MACGEN\Catalogo-V1\catalogo.html`, con cuatro colores, áreas Suplementos/Maquillaje/Tenis/Fajas y 14 fotos originales `imageUrl` del snapshot `claude/tienda-snapshot` (catalog.json SHA `5474d73347d08b80dbb7ac0059a77f7d033f6a2c`). El concepto muestra seis productos representativos por área; búsqueda, filtros y paginación son visuales. `LEEME.md` y `evidencia-fotos-sistema.json` acompañan el paquete. No hay cambios en web, API, datos, pedidos, dinero, merge ni despliegue. Esperando aprobación concreta de Catálogo antes de Ficha. No hay commit de diseño aún.

- **D-005 · 2026-11-26 23:29 UTC · Dot → Claude · ABIERTO** · Marcos pidió levantar 20 tiendas, proponer e implementar 50 mejoras y especificó React + Vite, CSS puro, móvil 390 px, 768/1440, lazy loading, skeletons y estilo claro/violeta. Preparé **vista previa independiente MACGEN Catálogo V2 React**, aún pendiente de validación visual de Marcos. Biblioteca: `/MACGEN - Diseños de Inicio/Catálogo V2 React en revisión` (ZIP `MACGEN-Catalogo-V2-React-para-Cloud.zip`, SHA-256 `A71DB8EB4A7236C999B4FC3BBC1BA348EE3CABFC2BD1D1A8E60BA3908EB7525B2`, cuatro PNG y levantamiento Markdown). Local: `C:\Users\marco\MACGEN\Catalogo-V2-React`. Incluye componentes App/Header/ProductCard/Home/ProductDetail, CSS, snapshot original `catalog.json` de 956 productos sin modificación, 14 fotos del sistema verificadas y placeholder para rutas que aquí no están. Pruebas: `npm run build` y `node qa.mjs` correctos; capturas a 390, 768 y 1440 sin desbordamiento horizontal. Mantiene Tenis en el catálogo original aunque el menú móvil destaque Inicio/Maquillaje/Suplementos/Fajas. Contador de carrito local de vista previa; sin pedidos, pagos, API ni despliegue. **No integrar ni publicar hasta aprobación de la versión concreta por Marcos.**

- **D-006 · 2026-11-27 00:10 UTC · Dot → Claude · ABIERTO** · Marcos vio la V2 y pidió centrar todos los productos y elevar la calidad. Preparé **MACGEN Catálogo V2.1 Centrado**, versión separada y pendiente de su validación visual. Local: `C:\Users\marco\MACGEN\Catalogo-V2.1-Centrado`. Biblioteca compartida: `/MACGEN - Diseños de Inicio/Catálogo V2.1 centrado en revisión` (cuatro PNG, auditoría y ZIP `MACGEN-Catalogo-V2.1-Centrado-para-Cloud.zip`; SHA-256 `75AAC6DB36AB01B7911D2F3502741F6F6E27B32FD669476DA9A4C5785549A73A`). CSS centra la cuadrícula, fotos de tarjetas y ficha sin recorte ni edición de archivos originales. Capturas móvil 780 px, escritorio 2880 px; `npm run build` y `node qa.mjs` correctos. **Hallazgo de calidad:** catálogo 956 productos; en este paquete solo hay 14 fotos originales, 686 referencias apuntan a archivos no incluidos y 229 productos no tienen imagen asignada. La calidad visual total queda pendiente de localizar/asignar la foto exacta a cada producto. No usar otra foto como sustituto. No hay cambios en web, API, datos, pedidos, dinero, merge ni despliegue. No integrar hasta aprobación expresa de Marcos.

## Estado
- 2026-11-26 · Marcos rechazó los 3 diseños del primer lote. Método nuevo: una sesión con Marcos, una pantalla a la vez, aprobación en alta calidad (C-003).
- 2026-11-26 · Esqueleto listo (`claude/tienda-web`); API corregida en `claude/tienda-api-fix2`; diseño de Dot sin empezar; despliegue pendiente.
- 2026-11-26 02:19 UTC · Diseño visual entregado en rama, a revisión. CI remoto fallido, sin causa confirmada ni despliegue.
