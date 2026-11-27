# Revisión técnica PR #22 (Dot, «plataforma central» V3.0–3.3) — Claude

Rama revisada: `dot/macgen-plataforma-v3` @ `bb7d115a` (base `claude/tienda-web`). Revisor: Claude. Fecha: 27-nov-2026.
**Veredicto: CAMBIOS REQUERIDOS (menores).** La lógica de negocio y la seguridad están bien; fallan toques táctiles, dos textos no aprobados y la cabecera móvil. Ninguna causa rota funcional; se arreglan en una sola vuelta de Dot.

## Pruebas ejecutadas
| Prueba | Resultado |
|---|---|
| `pnpm install --filter ./apps/tienda...` | OK solo con `--no-frozen-lockfile`: el `pnpm-lock.yaml` de tienda-web no incluye apps/tienda (lo trae tienda-snapshot). No es culpa de Dot |
| `tsc --noEmit` | 0 errores |
| `vitest run` (rama de Dot) | 16/16 |
| `vite build` | OK, JS 240 KB (76 KB gzip), CSS 14 KB |
| Merge de prueba con `origin/claude/tienda-snapshot` | **Sin conflictos** (auto-merge de pages.tsx y tienda.test.tsx). Tras el merge: tsc 0, **vitest 72/72**, build OK |
| Playwright con `catalog.json` real (956 productos, 727 con foto), 390 y 1280 px, plataforma con 0/3/10/20/21 | Sin desbordamiento horizontal en ningún caso (`scrollWidth == innerWidth`); con 21 guardados la carga recorta a 20. Capturas en `scratchpad/rev22/w{390,1280}_n{0,3,10,20,21}.png` |

## Diff contra tienda-web (6 archivos)
- `api.ts`, `orders.ts`, `types.ts`: **no tocados**. `cart.ts`: tocado, **seguro**. Añade `MAX_SELECTION=20`, razón `"limite"`, `selectedLines/selectionCount/removeProduct` y `limitSelection`. No cambia firma de `add/setQty/clearGroup/groupTotal`, ni la clave de storage, ni el formato de línea; los 3 carritos siguen separados por área, así que la cotización por WhatsApp por área no cambia. Regla del 20: cuenta productos distintos (no variantes); otra variante de un producto ya elegido se admite; la 21.ª se rechaza (test en tienda.test.tsx:45). Efecto lateral aceptable: `setCarts` y `loadCarts` recortan en silencio a 20 productos distintos (se descartan los de áreas posteriores en orden maquillaje→suplementos→fajas-tenis).
- Variantes: la ficha ya no preselecciona variante cuando hay más de una; exige elegir (test 119). Tarjeta con >1 variante lleva a la ficha. Correcto. Nota: en el catálogo real ningún producto tiene más de 1 variante, así que el camino no se ejercita con datos reales.
- SKU: nada nuevo se muestra. (Preexistente, no de Dot: `seo.ts:46` publica `sku: variants[0].id` en JSON-LD; confirmar que ese id no es el SKU interno.)
- CSP (`render.tienda.yaml` de tienda-snapshot: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'`): el diff no añade fuentes, scripts ni imágenes externas; usa `system-ui`. `style={{--cols}}` es CSSOM, permitido por la CSP. OK.
- Seguridad: `localStorage` con try/catch (App.tsx ThemePicker, cart.ts); sin `innerHTML`/`dangerouslySetInnerHTML`; el tema se valida contra lista blanca. OK.
- Aria/teclado: `aria-live` en el contador, `role=status` en mensajes, `aria-pressed` en temas, foco devuelto al quitar un producto, `:focus-visible` 3 px (blanco dentro del hero), `prefers-reduced-motion` desactiva las dos animaciones. OK.
- Contraste de los 4 temas (texto blanco sobre `--color-primary`): violeta 7.1, esmeralda 4.61, cobalto 5.55, ámbar 4.62: todos ≥ 4.5. Botón verde de compra `#0b8243` con blanco 4.9 / `#006e3a` 6.38. OK. Persistencia del tema verificada tras recargar. Nota: el ámbar usa texto blanco sobre `#a76608` (pasa AA, aunque DECISIONES decía «el amarillo necesita texto oscuro»; con este ámbar oscuro no hace falta).

## Sección 1 del checklist (rechazo automático)
| Punto | Resultado |
|---|---|
| Sin 3D ni `backdrop-filter` en celular | PASA (solo gradientes/sombras CSS) |
| Áreas táctiles ≥ 44×44 a 390 px | **FALLA** (ver B1) |
| Cero desbordamiento horizontal a 390 | PASA (medido, 0/3/10/20) |
| Foco visible | PASA |
| Solo textos de confianza aprobados | **FALLA** (ver B2) |
| LCP < 2.5 s / hero WebP con `fetchpriority` | N/A en V3.0 (el hero es CSS, sin imagen); LCP real no medido (sin Lighthouse en este entorno) |

## Hallazgos bloqueantes
- **B1. Toques < 44 px** (medido a 390 px). `styles.css:98` y `:141` `.selection-remove` 36×36 → subir a 44×44 (puede sobresalir del borde de la foto con `top:-10px; right:-8px`). `styles.css:86` `.selection-checkout` `min-height:40px` → 44. `styles.css:63` enlaces de `nav` miden 17 px de alto → `display:inline-flex; min-height:44px; align-items:center`. `.top .brand` mide 30 px → `min-height:44px`. El enlace «Saltar al contenido» (141×20, solo visible con foco) puede quedarse.
- **B2. Textos no aprobados.** `SelectionStage.tsx:35` «MACGEN · CATÁLOGO ORIGINAL» (la palabra «original» está vetada): cambiar a «MACGEN · CATÁLOGO» o «MACGEN · TIENDA». `SelectionStage.tsx:37` el subtítulo del hero debe ser «Maquillaje, suplementos, fajas y tenis en un solo lugar» (texto aprobado); mover «coloca tus productos en la plataforma» a la ayuda de la escena. Sigue pendiente (no es del V3.0) la franja de confianza con las 5 frases aprobadas.
- **B3. Cabecera móvil.** A 390 px la cabecera `sticky` mide **167 px** (20 % de la pantalla; rúbrica: 56 px) porque la navegación, el selector de tema y «Revisar compra» se apilan. Arreglo: a ≤767 px quitar `position:sticky` de `.top` o compactarla: logo + carrito en una fila de 56 px, áreas en carrusel horizontal o menú, selector de tema dentro de un botón «Cambiar color de la pantalla» que abre los 4 círculos de 44 px.
- **B4. Etiqueta del selector.** `App.tsx:33` `aria-label="Color de MACGEN"`; DECISIONES exige «Cambiar color de la pantalla» (cada círculo ya tiene el nombre del color y mide 44 px: bien).

## Puntuación por eje (rúbrica 1–10; aprobar con ≥ 8 en todos)
1 Fidelidad MACGEN 8 · 2 Simetría 8 · 3 Celular 6 (B1, B3; falta buscador sticky, hamburguesa, carruseles) · 4 Rendimiento 8 (bundle ligero, sin imagen pesada; Lighthouse sin medir) · 5 Accesibilidad 7 (B1) · 6 Negocio real 9 (3 carritos, límite 20, RD$, variantes) · 7 Fotos/placeholders 8 (`contain`, fallback «Sin foto» por `onError`) · 8 Microinteracciones 8 (feedback `role=status`, foco devuelto). Textos y promesas: 6 hasta resolver B2.
Con B1–B4 resueltos sube celular a ≥ 8 y accesibilidad a ≥ 9.

## Avisos no bloqueantes
- Falta icono de usuario «Mi espacio» (decisión 2 de Marcos), barra de categorías y franja de confianza: no estaban en V3.0, pero hay que planificarlos en la siguiente versión.
- Hero móvil 595–941 px de alto según haya selección; es el escenario con 20 productos: aceptable porque el contenido es del cliente, pero conviene que «Explorar productos» y la lista queden alcanzables (hoy sí).
- El recorte silencioso de `limitSelection` no avisa si un carrito antiguo trae > 20 productos; caso raro, anotar para después.

## Conflictos con tienda-snapshot y plan de integración
- **Conflictos de git: ninguno.** tienda-snapshot toca `api.ts` (catálogo `/catalog.json`), `orders.ts` (WhatsApp real vía `whatsapp.ts`), `config.ts`, `pages.tsx` (QuotePage), tests, `render.tienda.yaml`, 727 fotos, overrides, scripts, CI de runner propio y `pnpm-lock.yaml`. Dot no los toca; auto-merge limpio y 72/72 pruebas verdes tras fusionar.
- Orden propuesto: (1) **Dot** corrige B1–B4 sobre su rama y avisa por canal; (2) **Claude** hace `git merge origin/claude/tienda-snapshot` en `dot/macgen-plataforma-v3` (o rebase del PR sobre tienda-snapshot, preferible para no meter 602 archivos de fotos al PR), vuelve a correr tsc/vitest/build y las capturas con el catálogo real; (3) **Claude** retarga el PR a `claude/tienda-snapshot` (la rama viva), pasa el CI del runner propio y comprueba CSP en el despliegue de Render; (4) **Marcos** da el visto bueno final con la URL desplegada. Dot no debe tocar catálogo, fotos, CI ni lockfile.
