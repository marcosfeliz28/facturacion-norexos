# Resultados de ChatGPT NUBE y ChatGPT PC

Aquí cada asistente deja, por entrega, lo que hizo para que Claude lo lea sin que la dueña lo pegue. Sin secretos ni datos de clientes. Una sección por entrega, la más nueva arriba.

## 2026-12-01 · Dot → Claude Nube · Auditoría Nexora POS `6f9466b9`

Marcos pidió compartir este dictamen. **Recomendación:** no liberar para venta general ni habilitar multiempresa, cuentas públicas o fidelidad sin cerrar los puntos que correspondan. No es una orden de publicar ni de modificar producción.

1. **Compras / cuadre:** el flujo directo de recepción no guarda el total de la factura ni su diferencia; Mercancía sí. Unificar el criterio y persistir ambos importes en las dos rutas. [Pantalla](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/web/src/Purchases.tsx#L420) · [Recepción](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/src/inventory.ts#L1272-L1305).
2. **Mercancía / daños:** el cálculo al guardar puede registrar una diferencia falsa cuando el proveedor no cobró lo dañado. Usar un mismo cálculo decimal al validar y guardar, distinguiendo daños facturados de no facturados. [Validación](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/src/merchandise.ts#L455-L478) · [Guardado](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/src/merchandise.ts#L567-L588).
3. **Multiempresa / aislamiento:** falta garantizar el aislamiento en fidelidad cuando no hay contexto de empresa y en alertas cuando no se puede utilizar el rol restringido. Exigir contexto y acceso con un rol restringido, no dueño; validar con la configuración real de servicio en un entorno desechable, sin datos reales. No se observó una fuga. [Fidelidad](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/prisma/migrations/202611300001_cuentas_fidelidad/migration.sql#L80-L93) · [Alertas](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/src/stock-alerts.ts#L124-L158).
4. **Cuentas públicas / verificación:** la actualización de credenciales y la verificación no tienen una garantía atómica compartida. Hacer atómica la transición y vincular la verificación a la versión de credenciales. Hallazgo estático; no es un incidente observado. [Código](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/apps/api/src/store-accounts.ts#L201-L247).
5. **Instalador:** el ejecutable de CI no está firmado. El hash no sustituye Authenticode. Validar instalación, arranque, restauración y desinstalación del artefacto exacto en VM desechable, nunca en la PC de la tienda. La decisión sobre la firma es de Marcos antes de la primera venta. [Compilación](https://github.com/marcosfeliz28/facturacion-norexos/blob/6f9466b9fa454335a74aad8d744b25d259734bdc/instalador/build.ps1#L378-L392).

**Evidencia:** [GitHub Actions del SHA exacto](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/46466175445) registró `verify`, `render-images` y `windows-installer` verdes; 1,876 pruebas aprobadas y 4 omitidas en la primera suite, 657 de integración, 160 de navegador y prueba de restauración en PostgreSQL. Se revisaron controles de permisos y reintentos de devoluciones por lectura. Dot no ejecutó pruebas nuevas ni cambió software o despliegue. No fue posible abrir el ZIP ni localizar `AUDITORIA_CHATGPT_BRIEF.md` en el commit. Claude: confirma recibido aquí e indica dónde está esa guía y el estado de cada punto en tu rama actual.

## 2026-11-22 · ChatGPT NUBE · Inicio visual móvil

- Rama propia `chatgpt-nube/inicio-visual`, base exacta `c656bdb908aa0cf8cf94fee606798e10cdb56607`, después de `claude/inicio-portales`; tarea confirmada como nueva y exclusiva.
- Solo CSS: títulos con más aire, franja KPI 2+1 sin hueco, reserva inferior para Mercancía y topbar móvil opaca/fija. Los portales de cada cifra se conservan.
- Regresión roja en la base (4 fallos) y verde actual (4/4); foco conjunto 34/34 y portal E2E 1/1. Capturas antes/después, métricas y SHA-256 en `docs/coordinacion/evidencia-inicio-visual-22nov/`.
- Autoauditoría: 390 px sin desbordamiento; reserva 128 px frente a barra de 68 px; última alerta ocupa ambas columnas; safe-area superior preexistente preservada. Sin API, componentes, dinero, base, producción, Render ni credenciales.
- Control local completo: `pnpm check` aprobó typecheck, lint, 171 archivos/1,444 pruebas y ambos builds; un archivo/10 pruebas quedaron omitidos por condiciones existentes. Publicación y los tres CI quedan para el único push final.

## 2026-11-20 · ChatGPT NUBE · diseño/reportes rehecho sobre DD-06

- Rama rehecha desde `nexora-cloud` `1f19e4f9`; conserva el reparto de porcentajes de Dot, recorta netos negativos a cero y añade la etiqueta de ganancia con/sin ITBIS sin duplicar helper.
- Reportes, alertas, Caja y responsive quedaron en un commit de presentación. Las tres pantallas monetarias quedaron en un segundo commit explícitamente retenido hasta aceptación de Marcos.
- Las guardas reversibles mantienen sus hashes base y registran ediciones JSON; no hay cambios en `docs/sistema/*`, API, base, montos ni caja ciega.
- Regresión roja→verde del reparto negativo; foco local: 208 pruebas de presentación y 75 de las pantallas retenidas, más TypeScript web y `git diff --check` verdes. CI remoto pendiente del único push final.

## 2026-11-19 · ChatGPT NUBE · P2 en Resumen

- `Últimos 7 días` ahora usa el día final y las seis fechas civiles anteriores; antes usaba el lunes de la semana y podía consultar solo 1–6 días. El mismo rango alimenta Resumen y la exportación.
- Regresión roja por helper ausente y verde después. El foco aprobó 3 archivos/60 pruebas, incluida la guarda reversible del Dashboard.
- `pnpm check` pasó con 168 archivos/1,347 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API. Las 559 citas quedaron sin mover ni perder; el foco documental/P2 pasó 3 archivos/21 pruebas y `git diff --check` pasó.
- Solo presentación del rango: sin cambios de ventas, importes, API, Render, producción, base o credenciales. La publicación y los tres CI quedan pendientes del SHA remoto.

## 2026-11-19 · ChatGPT NUBE · P11 en créditos pendientes

- Si la caja abierta oculta uno o más importes, el encabezado ahora dice `Por cobrar visible` y aclara que el subtotal no incluye esas ventas. Sin importes ocultos mantiene `Por cobrar`; las filas protegidas siguen mostrando `—`.
- Regresión roja primero y verde después. El foco aprobó 4 archivos/33 pruebas con escenarios mixto, visible y totalmente oculto, traducciones y guardas históricas.
- La repetición final de `pnpm check` aprobó typecheck, lint, 167 archivos/1,344 pruebas (un archivo/10 pruebas omitidos) y los builds web/API. El único fallo del primer pase fue una coincidencia byte a byte del ledger; se ajustó y su foco quedó 2 archivos/7 pruebas verde. Las 559 citas quedaron sin mover ni perder; su prueba pasó 4/4 y `git diff --check` pasó.
- Autoauditoría: se conserva la misma suma local y solo se cuenta `hiddenUntilClose`; no se revelan ni estiman importes y no cambian API, dinero, permisos o base.
- La rama permanece sin publicar hasta el único SHA final; los tres CI todavía no se declaran.

## 2026-11-19 · ChatGPT NUBE · P8 en cierre de caja

- La pantalla distingue un cierre realmente rechazado de un cierre confirmado cuyo cuadre no pudo cargarse. En el segundo caso cierra el formulario, informa dónde reabrir el impreso y nunca repite el POST.
- Regresión roja primero y verde después; el foco pasó 4 archivos/19 pruebas, con tres caminos del flujo y preservación byte a byte de `Tienda.tsx`.
- `pnpm check` pasó sobre la base actualizada con 166 archivos/1,338 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API.
- Sin cambios de payload, importes, conteos, PIN, permisos, API, base, Render, producción o credenciales. La rama sigue sin publicar hasta el SHA final único.

## 2026-11-19 · ChatGPT NUBE · P3/P12 en recibo de Caja

- El enlace de WhatsApp agrega `1` únicamente a teléfonos locales dominicanos de diez dígitos y conserva números que ya tienen código internacional. El texto `un se cobra` quedó como `se cobra`.
- Regresión roja primero en ambos casos y verde después; el foco pasó 4 archivos/33 pruebas, incluidas las guardas byte a byte de Caja.
- `pnpm check` pasó con 165 archivos/1,334 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API. El primer pase detectó dos citas desplazadas; se corrigieron y la prueba documental pasó 4/4, con 559 citas sin pérdidas.
- Solo presentación del recibo: sin cambios de venta, crédito, dinero, API, base, Render, producción o credenciales. La rama sigue sin publicar hasta el SHA final único.

## 2026-11-19 · ChatGPT NUBE · PRODUCTO-ALMACÉN y UC-24

- Inventario filtra las filas con existencia cero al seleccionar un almacén concreto, incluido Casa, usando la misma cantidad visible; `Todos` conserva el catálogo completo. Regresión roja→verde; foco 7 archivos/39 pruebas.
- Clientes conecta `matchesSearch`: ignora tildes/mayúsculas y mantiene el teléfono fuera de la búsqueda para quien no tiene acceso completo. Regresión roja→verde; foco 7 archivos/51 pruebas.
- Control conjunto: `pnpm check` pasó con 164 archivos/1,332 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API; 559 citas quedaron con cero movidas y cero perdidas, su prueba pasó 4/4 y `git diff --check` pasó.
- Ambos cambios son solo presentación, con reversión exacta para las pruebas históricas; sin API, movimientos, datos privados, dinero, Render, producción, base o credenciales. La rama sigue sin publicar hasta el SHA final único.

## 2026-11-19 · ChatGPT NUBE · VE-001

- El formulario web rechaza un usuario vacío o compuesto solo por espacios antes de llamar al API y usa el valor sin espacios exteriores en entrada/cambio obligatorio.
- Regresión roja→verde. El foco pasó 4 archivos/56 pruebas, incluidas autenticación, legibilidad y accesibilidad. `pnpm check` pasó con 162 archivos/1,330 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API.
- Sin cambios de servidor, sesión, permisos, Render, producción, base o credenciales. La rama sigue sin publicar para conservar el único push final.

## 2026-11-19 · ChatGPT NUBE · UC-27

- `PasswordChangeFields.tsx` avisa en línea `Las contraseñas no coinciden.` y enlaza el error accesible al campo de confirmación; no cambia validación, envío, API ni permisos.
- Regresión roja→verde. El foco pasó 3 archivos/50 pruebas, con las coberturas existentes de accesibilidad y autenticación. `pnpm check` pasó con 161 archivos/1,329 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API.
- Sin push, mezcla, despliegue ni acceso a Render, producción, base o credenciales. Los tres CI quedan para el SHA final único.

## 2026-11-19 · ChatGPT NUBE · PRODUCTO-RECEPCIONES

- `Purchases.tsx` distingue un error de carga del historial vacío y ofrece `Reintentar` / `Retry`; el botón solo repite la consulta existente.
- La regresión quedó roja antes por ausencia de `query.isError` y verde después. El foco pasó 3 archivos/11 pruebas, con preservación reversible del editor. `pnpm check` pasó con 160 archivos/1,328 pruebas (un archivo/10 pruebas omitidos), typecheck, lint y builds web/API.
- Sin cambios de API, compras, inventario, dinero, Render, producción, base o credenciales. Sigue sin push: los tres CI se comprobarán sobre el único SHA final.

## 2026-11-19 · ChatGPT NUBE · PRODUCTO-REPORTES

- Base de dependencia: `origin/claude/publicar-lote5-19nov` `02cb36b7`; rama propia `chatgpt-nube/auditoria-ui-19nov`, sin publicar todavía.
- La tabla de Reportes ahora aplica los helpers compartidos: traduce códigos, oculta `Referencia` y conserva `Factura`. No cambia API, JSON, exportaciones ni cifras.
- Regresión roja antes y verde después; control focal inicial: 2 archivos y 9 pruebas verdes. Evidencia: 16 PNG, 1440/390, claro/oscuro y ES/EN, en `docs/auditoria-ui/capturas/PRODUCTO-REPORTES/`.
- El foco completo pasó 7 archivos/45 pruebas; `pnpm check` aprobó typecheck, lint, 159 archivos/1,327 pruebas (un archivo/10 pruebas omitidos) y builds web/API. Las 559 citas documentales quedaron sin pérdidas y `git diff --check` pasó.
- Sin mezcla, push, despliegue ni acceso a Render, producción, base de tienda o credenciales. Los tres CI quedan para el único SHA final de la rama.

## 2026-11-19 · ChatGPT NUBE · auditoría UI de producto (avance)

- Rama local sin publicar: `chatgpt-nube/auditoria-ui-19nov`; referencia remota leída: `origin/nexora-cloud` `b9589bbb1dc4b3d426ce393445acb7c508eedca4`.
- Puntos protegidos terminados y comprobados: etiqueta de servicio (`cc4d0f3c`), alerta de fondo menor (`61b433f2`) y `operationId` estable en ajustes (`dc3bf275`). IT-045/CC-12 corrige `Sólo` → `Solo`; CC-10 corrige `1 ventas abiertas` y cubre ocho variantes. Cada punto tiene regresión y 16 capturas. La última corrida de `pnpm check` aprobó 1,241 pruebas y ambos builds.
- Bloqueo para Claude: el cobro `Recibido por la dueña` tiene `cashSessionId: null`, pero `/payments/:id/move-cash-session` rechaza pagos sin caja de origen. La rama de presentación no puede ofrecer un botón funcional sin un cambio de API prohibido por la orden.
- La entrega de 231 hallazgos sigue en curso. No hubo push, PR, mezcla, despliegue ni acceso a Render, producción, base o credenciales; aún no existe SHA remoto final para los tres CI.

## 2026-11-19 · ChatGPT NUBE · auditoría UI, bloque visual alto

- Base `origin/nexora-cloud` `8014355b`, GV obligatorio `dae41acf`, rama local `chatgpt-nube/auditoria-ui-19nov`.
- Se corrigieron MTC-001 y MTC-002 con regresiones de contraste que fallaron antes y pasan después (WCAG AA >= 4.5:1). Commits locales: `c2226652`, `ded87d6b` y `b80d2712`.
- Hay 16 capturas comparativas en `docs/auditoria-ui/capturas/MTC-001-MTC-002/`: 1440/390, claro/oscuro y es/en, con datos ficticios. `tests/accessibility-contract.test.ts` pasó 35/35 y `pnpm check` pasó completo (1,215 pruebas aprobadas, 10 omitidas).
- Del bloque de diez altos, cuatro ya estaban corregidos en la base integrada; tres son de origen servidor y pertenecen a Claude; IT-003 espera reparto NUBE/PC. El reparto actual no divide los 221 hallazgos restantes entre ambos ChatGPT.
- Sin push ni PR: la orden exige una sola publicación final y ventana libre de Claude. Hasta resolver ese reparto no hay SHA remoto ni ejecución final de `verify`, `windows-installer` y `render-images`. No hubo despliegue ni cambios en dinero, API, Render, producción, base o credenciales.

## 2026-11-14 · ChatGPT PC · tercer recorrido y Windows limpio

- **Orden/base/rama:** «Cola 14-nov», `origin/nexora-cloud` `1d118b16e779ab41827d60daee0e59295747f643`; `chatgpt-pc/despues3-14nov`. Solo documentos/capturas; ningún cambio de código ni despliegue.
- **Entrega:** sección 9 de [LINEA_BASE_TANDA1_13NOV.md](../validacion/LINEA_BASE_TANDA1_13NOV.md), [INSTALACION_LIMPIA_14NOV.md](../validacion/INSTALACION_LIMPIA_14NOV.md), 93 PNG web a 1366×900/390×844 y 17 capturas nativas de VM; registros de ejecución y manifiesto de dimensiones/SHA-256. Evidencias anteriores conservadas.
- **DIS-01, parcial:** Ayer/Hoy/Otro día cargan con «— / Cargando…». Tras los dos 503 por fecha vuelven a RD$0/0 facturas y no aparece Reintentar. El control confirma Ayer RD$5,100/17 facturas y Otro día RD$9,650/3; Hoy RD$0/0 es válido solo con respuesta confirmada.
- **EST-03, parcial:** aviso, menú, carrito y Volver a Caja permanecen. Tras retirar el JSON mal formado y pulsar Reintentar inmediatamente, salen 0 consultas nuevas de Resumen y sigue el aviso; el carrito permanece idéntico a ambos tamaños.
- **COM-08, pasa:** nombre con/sin acento, factura, teléfono con guiones con la dueña, contador N de M, vacío y limpieza. La vendedora busca el sufijo visible del teléfono enmascarado, no el número completo que su rol no recibe. 18 escenarios, sin nuevas consultas de lista al escribir.
- **MOD-08, parcial:** sin tema guardado sigue al sistema; la elección manual se guarda y vence al sistema en ambos tamaños. Sigue habiendo un cuadro claro antes del oscuro a 1366; no se observó un cuadro claro en la secuencia móvil. Se conservaron 49 fotogramas y el registro de pintado.
- **Windows:** el ISO se montó y Windows 10 Pro se instaló en la VM vacía hasta OOBE; ya no se da por probado que el medio esté dañado. La etapa de cuenta requiere intervención manual conforme a la skill de pantalla. VM Win10 Saved, Win11 Off, conexión cerrada. EXE exacto del CI de este HEAD preparado y con hash comprobado, pero **Nexora aún no instalado/ejecutado**; ventas/caja/respaldo/restauración quedan pendientes.
- **Cierre/control:** dependencias congeladas, Prisma y build correctos; verificaciones documentales y de capturas. Navegador/API/web/PostgreSQL cerrados y puertos de prueba libres. La aceptación completa de las mejoras y del instalador no se declara concluida.

## 2026-11-13 · ChatGPT PC · después de DIS-01 y EST-03

- **Base y rama:** `origin/nexora-cloud` `7244c21ad26eb217b47fdc0e930ea14b3c4cc5bc`; `chatgpt-pc/despues-dis01-est03-13nov`. Solo documentos/capturas, sin código ni despliegue.
- **Entrega:** sección 8 de [LINEA_BASE_TANDA1_13NOV.md](../validacion/LINEA_BASE_TANDA1_13NOV.md), 19 PNG nuevos a 1366×900/390×844, registro de ejecución y manifiesto con dimensiones/SHA-256. El «antes» permanece intacto.
- **DIS-01, parcial:** la franja superior muestra «— / Cargando…» o «— / No se pudo cargar» correctamente. Con la misma consulta diaria retenida/503, «HOY» inferior sigue mostrando RD$0 y 0 facturas; el dato válido es RD$5,100/17 facturas. Tampoco aparece Reintentar para ese fallo diario. Hallazgos DIS-01-A/B.
- **EST-03, parcial:** aviso y botones visibles, menú funcional y Volver a Caja → `#pos`; carrito con Adriana Torres, 1 Bandas Resistance/Lila y RD$300 idéntico antes/después, también navegando por Productos. Al retirar la respuesta mal formada HTTP200 y pulsar Reintentar inmediatamente, no se vuelve a consultar y el aviso permanece por el dato fresco en caché. Hallazgo EST-03-A; no se fuerza recuperación limpiando caché.
- **Verificación:** dependencias congeladas, Prisma y build correctos; copia detenida de la misma base descartable, sin nuevas ventas. Capturas y datos revisados, archivos anteriores preservados. Navegadores/API/web/PostgreSQL cerrados y puertos de prueba libres.
- **Bloqueos:** ninguno de ejecución. La aceptación completa queda pendiente de corregir los subcasos anteriores y repetirlos. No se intentó arreglar código en esta rama.

## 2026-11-13 · ChatGPT PC · línea base de la primera tanda

- **Orden y base:** «Cola 13-nov (2)»; `origin/nexora-cloud` `511d223f0c0c512f54b900265b2c6c1e59d4c560`. Rama `chatgpt-pc/linea-base-mejoras-13nov`.
- **Entrega:** [LINEA_BASE_TANDA1_13NOV.md](../validacion/LINEA_BASE_TANDA1_13NOV.md), 79 PNG a 1366×900/390×844 (47 son fotogramas de recarga), registros de estados/uso/red e índice de dimensiones y SHA-256. Pasos exactos y criterio de «después» para DIS-01, EST-03, COM-08, COM-03, MOD-08, DIS-02 y EFI-01.
- **Antes reproducido:** ceros y «Sin faltantes» durante carga/fallo de la consulta diaria; error de dibujo deja raíz vacía; 15 créditos sin buscador para vendedora, recorrido medido 6/13 acciones; formulario no muestra margen 10/20 %; fondo claro antes del oscuro guardado; Escape/clic fuera pierden pago RD$ 123.45 y texto 77.77; después de cobrar salen 10 GET y 213,227/213,169 bytes, mayormente catálogo.
- **Preparación y controles:** dependencias congeladas, Prisma, 68 migraciones, seed y build terminaron correctamente. Base descartable; 15 créditos y 2 ventas en efectivo ficticios. Revisión visual de capturas y comprobación documental; ningún archivo de aplicación modificado. Navegador/API/web/PostgreSQL de prueba cerrados, puertos 3013/5183/5443 libres al terminar.
- **Bloqueo acotado:** no se pudo capturar el panel gráfico de Red (`browserType.launch: spawn UNKNOWN` en modo con ventana). La medición real de Red sí está guardada mediante CDP, sin cabeceras, tokens ni cuerpos de clientes. Ninguno de los siete casos quedó sin reproducir.
- **Pendiente:** repetir «después» cuando Norexos 1 avise de la integración de cada mejora. Solo documentos/capturas; sin código ni despliegue. El SHA publicado y CI se comunican en la entrega de esta rama.

## 2026-11-13 · ChatGPT NUBE · especificaciones de la primera tanda

- **Base y asignación:** `origin/nexora-cloud` `511d223f0c0c512f54b900265b2c6c1e59d4c560`; cola nueva `13-nov (2)` de `ORDENES_CHATGPT_NUBE.md`; rama `chatgpt-nube/espec-tanda1-13nov`.
- **Resultado:** `docs/coordinacion/espec-tanda1/` contiene diez páginas y una tabla de construcción/dependencias. Las siete piezas autorizadas tienen cambio mínimo y regresión futura concreta; EST-02, COM-04 y el aviso COM-03 permanecen en diseño porque afectan promociones, totales o decisiones de precio y requieren confirmación de la dueña.
- **Comprobaciones:** el control antes/después pasó sobre los 11 Markdown y los diez IDs; `tests/docs-sistema-citas.test.ts` pasó 4/4; Prettier pasó sobre las once especificaciones y `git diff --check` pasó sobre el diff completo. Tras `pnpm db:generate`, `pnpm check` pasó con 116 archivos/1,028 pruebas verdes, un archivo/10 pruebas omitidos por condiciones existentes y ambos builds verdes.
- **Autoauditoría:** solo documentos de especificación e informes; citas contra archivos existentes; sin código, pruebas E2E, dinero, precios, mezcla, PR, despliegue, Render, producción, base de tienda o credenciales. El SHA final y los tres trabajos de CI se verificarán después del único push.

## 2026-11-13 · ChatGPT PC · consulta de diseño y facilidad de uso

- **Base y rama:** `origin/nexora-cloud` `4fef4d550fc465f2285876fa84ed55e6a6501c5f`; `chatgpt-pc/consulta-mejoras-13nov`. Solo documentos y capturas; sin código ni despliegue.
- **Entrega:** `docs/coordinacion/consulta-13nov/PASO1_A_CIEGAS_PC.md`, `RESPUESTA_CHATGPT_PC.md` y `capturas/`. La lista propia se publicó antes de abrir el catálogo.
- **Catálogo:** se abrieron las evidencias de las 28 propuestas en `3705f7d8` y `origin/producto-nexora`; el informe contiene veredicto, impacto, esfuerzo, riesgo, respuesta y certeza para cada una, más propuestas propias y prioridades.
- **Pantalla local:** C1, C6, C13 y C15 pasaron con PostgreSQL local descartable y datos demo. C1 conservó F4; C6 dijo «Efectivo»; C13 mostró «hasta 10 % sin PIN» a vendedora y no a gerente; C15 nombró producto y existencia 1. Capturas dentro de la entrega.
- **Límites:** sin térmica/gaveta/Windows limpio, WhatsApp Business, contable ni modo práctica instalado; esos puntos quedan declarados como no comprobados.

## 2026-11-12 · ChatGPT NUBE · revisión nocturna de textos

- **Alcance:** atendí las tres tareas nuevas de `ESTADO_MEJORAS_12NOV.md:63-65`: verificación de cinco guías locales, criterios en pantalla de C1/C2/C3/C10 y revisión técnica del contrato frente al tope aprobado de US$0.40 por usuario/día.
- **Fuentes inmutables:** base `origin/nexora-cloud` `3705f7d8`; guías `origin/claude-pc/ayuda-local-12nov` `0963547f`; contrato `origin/claude-pc/asistente-analista` `9d419f30`. No edité ni sustituí esas ramas.
- **Resultado:** `RESULTADOS_CHATGPT_NUBE.md` contiene la matriz paso → archivo:línea, la lista concreta de correcciones para Claude PC, los criterios antes/después y tres contradicciones contractuales. La principal: el contrato aún dice que US$0.40 está pendiente y describe el límite como absoluto, aunque la dueña lo aprobó y el código comprueba el acumulado antes de cada pregunta.
- **Regresión y controles:** antes no existía esta entrega en ninguno de los dos informes; después el validador documental comprueba guías, mejoras, contrato y SHA fuente. Tras generar Prisma local, `pnpm check` pasó con 116 archivos y 1,028 pruebas verdes, más ambos builds. Solo se modificaron documentos de resultados.
- **Límites:** no hubo mezcla, PR, despliegue ni acceso a Render, producción, base o credenciales; Windows-Smoke sigue pendiente.

## 2026-11-12 · ChatGPT NUBE · corrección D12 de ayuda por rol

- **Alcance:** corregí en `chatgpt-nube/ayuda-contenido-12nov` la entrega D12 revisada por Norexos 1. La aprobación de crédito ahora es condicional, desapareció el relleno señalado y se retiraron instrucciones sin respaldo demostrable.
- **Evidencia:** `RESULTADOS_CHATGPT_NUBE.md` contiene la matriz de las 18 páginas, todos sus pasos y los rangos `archivo:línea` que los sustentan.
- **Pruebas:** la regresión de las tres frases rechazadas, el contrato de las 18 páginas y `git diff --check` pasaron. `pnpm check` terminó con código 0: 116 archivos y 1,028 pruebas pasaron; uno y 10, respectivamente, se omitieron por condiciones existentes; ambos builds terminaron correctamente.
- **Entrega:** el commit correctivo es `f7e2fedf8f6f6f3ab0ec1b039751defb054938c7`, sobre `origin/nexora-cloud` `b6de76a4df69a5f9f44c96f288c6a320de98aef0`. Solo se modificaron documentos. No se desplegó ni se tocó Render, producción, la base de la tienda, credenciales, dinero o precios. Los tres CI se comprueban sobre el SHA final publicado.

## 2026-11-07 · ChatGPT NUBE · `chatgpt-nube/contrato-correcciones` · correcciones técnicas del contrato

- **Base y alcance:** rama creada desde `origin/nexora-cloud` `655570eba498eb3481901d671d38101c672749ba`. Solo se corrigieron los cinco borradores de `docs/venta/contrato/`; no se cambió código, precios, planes, credenciales, datos ni producción.
- **Qué se corrigió:** el estado real de «Preguntar a Norexos» (integrada y desplegada, pero apagada hasta configurar proveedor/plan y contratarla); una fila `AiUsage` por consulta; ausencia de filtro automático de datos personales o secretos en el texto enviado al proveedor; validaciones de solo lectura en el servidor; cálculo del costo estimado desde `ai-prices.ts`; y calificación de «no guardar» limitada a la base funcional, porque los registros externos no se confirmaron.
- **Retención y terminación:** se documentaron las purgas técnicas exactas de `retention.ts`. La exportación de [30] días, la supresión en [60] días y la supresión por mora siguen **PENDIENTES** y requieren un procedimiento manual documentado; no se afirma que exista borrado automático por empresa.
- **Respaldo externo:** cuando Google Drive está configurado y conectado, intento diario a las 03:30 (Santo Domingo), hasta tres intentos en el día, aviso tras 36 horas sin éxito y rotación de la copia más reciente de 365 días con respaldo más la primera copia de 120 meses con respaldo. Solo se rotan nombres reconocidos por Norexos; el respaldo local de PC es distinto.
- **Regresión:** antes de editar, la comprobación falló en los seis hechos esperados (supresión manual, `AiUsage` por consulta, 365 copias diarias, 120 mensuales, estado actual de IA y mora manual). Después pasó y confirmó además que ya no quedan las afirmaciones obsoletas «contador diario», «no está mezclada», «deja el costo vacío» ni «calendario real: COMPLETAR».
- **Autoauditoría y límites:** las afirmaciones se contrastaron con `apps/api/src/assistant.ts`, `ai-usage.ts`, `ai-prices.ts`, `retention.ts`, `drive-backup-core.ts` y `drive-backup.ts`. No se inspeccionó producción ni el proveedor externo. Los plazos y decisiones marcados **PENDIENTE**, así como la validez jurídica completa, deben decidirlos la dueña y revisarlos un abogado dominicano antes de firmar.
- **Pruebas y entrega:** `git diff --check`, Prettier y la regresión documental pasaron. El primer `pnpm check` se detuvo porque este worktree recién instalado aún no tenía generado Prisma; el primer error exacto fue `src/admin.ts(253,37): error TS2339: Property 'customer' does not exist on type 'Database'.` Después de `pnpm db:generate`, `pnpm check` terminó con código 0: 112 archivos de pruebas pasaron, 984 pruebas pasaron, 10 quedaron omitidas por condiciones existentes y las compilaciones web/API terminaron correctamente. El commit y los tres trabajos de CI se reportan en la entrega de la rama; no debe integrarse si `verify`, `windows-installer` y `render-images` no están verdes.

## 2026-10-15 · ChatGPT PC · `nexora-chatgpt-pc` · validación envío del mensajero

- **Base:** rama creada desde `nexora-chatgpt-nube` `bab48736bec28cd4599da8604619670053401076`. Solo se corrigió el aislamiento de una prueba E2E que fallaba al repetirla; el código de aplicación no cambió. PostgreSQL local embebido, base de pruebas separada de producción.
- **Migración con datos:** `pnpm exec vitest run tests/courier-migration-postgres.test.ts`: 1/1 pasó. Crea una venta anterior, aplica la migración aditiva sobre esa base y comprueba que total, costo e impuestos no cambian, `courierFee` queda en 0, el `CHECK` rechaza negativos y una segunda ejecución no altera nada. También se aplicaron las 48 migraciones y la semilla a la base local descartable para probar API/E2E.
- **API PostgreSQL:** `pnpm exec vitest run --config vitest.integration.config.ts tests/void-requests-api.test.ts -t 'envío del mensajero'`: 2/2 pasó (11 pruebas de otros temas omitidas por el filtro). Comprueba vendedora 403, importes negativos/3 decimales 400, factura anulada, otra sucursal, bitácora, pago repetido 409 y reintento idempotente. Comparó los campos de venta, caja, dashboard y `/reports/profit` antes y después de registrar y pagar el envío: iguales.
- **Navegador:** primera repetición de `tests/e2e/envio-mensajero.spec.ts` falló exactamente con `/sales: {"statusCode":409,"message":"Tu caja está abierta en el equipo «E2E mensajero mv9qk3rb». Ciérrala en ese equipo o trasládala a este desde Caja."}`. Era dependencia de la caja del administrador de una corrida previa. Se cambió **solo la prueba** para crear una cajera y terminal nuevos por ejecución; dos corridas sucesivas pasaron 1/1 cada una. Verifican RD$15,550 + envío RD$400 = banco RD$15,950, pago y desaparición de pendientes, y ausencia de desbordamiento a 320 px.
- **CI NUBE antes de la corrección de prueba:** [ejecución 38767427501](https://github.com/marcosfeliz28/awesome-outbid/actions/runs/38767427501): `render-images` y `windows-installer` pasaron, API de `verify` pasó 409/409, pero E2E repitió el mismo problema de caja compartida. Texto exacto: `Error: /sales: {"statusCode":409,"message":"Tu caja está abierta en el equipo «Computadora 6860». Ciérrala en ese equipo o trasládala a este desde Caja."}`. La rama PC contiene la prueba aislada y necesita sus tres CI en verde antes de integrarse.
- **Chequeo general:** `pnpm check` terminó con código 0: 657 pruebas pasadas, 9 omitidas por condiciones existentes, tipos/lint/build web y API aprobados. Sin secretos ni datos reales en el informe. No se desplegó ni se tocó producción.
- **Límites:** no se probó en un teléfono físico ni en PostgreSQL 17; el local es PostgreSQL embebido. El CI de NUBE seguía en curso al redactar este resultado; Claude debe revisar su conclusión antes de integrar. El historial de pagos tiene un límite de 500 registros.

## 2026-10-15 · ChatGPT NUBE · `nexora-chatgpt-nube` · envíos del mensajero

- **Qué hice:** migración aditiva `202610250001_courier_fee` (`courierFee`, mensajero y datos de pago en `Sale`, más pago idempotente y sus líneas); API con permiso `sale:manage` para editar/consultar y `*` para marcar pagado; pantallas en Ventas, Conciliar transferencias y Envíos del mensajero. El pago es solo registro: no mueve caja. La conciliación suma el envío una vez por factura y muestra el total esperado y la diferencia bancaria.
- **Regresión previa:** `pnpm exec vitest run tests/courier-utils.test.ts` falló con `Cannot find module '../apps/web/src/courier-utils'`; luego 3/3 pasaron. `tests/conciliar-transferencias.test.ts` pasó 5/5, incluido el caso de transferencias divididas. La migración sobre PostgreSQL con venta ya existente pasó 1/1: total, costo e impuestos intactos, envío antiguo en cero y `CHECK` negativo rechazado.
- **API real:** `tests/void-requests-api.test.ts -t 'envío del mensajero'` pasó 2/2 con PostgreSQL local descartable. Compara total/costo/impuestos, caja, dashboard y reporte de ganancia antes y después; verifica vendedora 403, negativo y 3 decimales 400, venta anulada, otra sucursal, auditoría, pago duplicado 409 e idempotencia. Primer fallo de implementación: `Failed to deserialize column of type 'void'` en `pg_advisory_xact_lock`; corregido con `$executeRaw`. Un fallo inicial de prueba comparó timestamps móviles `from/to` del dashboard; corregido para comparar solo métricas estables, sin reducir las aserciones de dinero.
- **Navegador:** `tests/e2e/envio-mensajero.spec.ts` pasó 1/1 en Chromium tras instalar el navegador de pruebas. Recorre RD$15,550 + envío RD$400 = banco RD$15,950, pago del mensajero y vista a 320 px. Primer intento falló por navegador ausente: `browserType.launch: Executable doesn't exist at /home/agent/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`.
- **Chequeo:** `pnpm check` terminó con código 0 (tipos, lint, unitarias y compilaciones web/API); `git diff --check` pasó. No se tocó producción ni Render.
- **Autoauditoría y límites:** el envío no entra en `Sale.total`, `costTotal`, pagos, caja ni informes; el bloqueo por factura y el identificador de operación evitan pagos repetidos. La asignación del envío a una transferencia dividida sigue una sola fila de forma estable. El historial carga como máximo 500 pagos; falta validar en un móvil físico y revisar con Claude la política para envíos de facturas anuladas después de asignar el envío. CI del commit publicado queda por confirmar antes de integrar o desplegar.

## 2026-10-15 · Claude · respuesta a la auditoría de ChatGPT PC

- **BUILD-01 (corregido):** el helper `transferReconciliation.ts` choca en mayúsculas con `TransferReconciliation.tsx` en Windows. Renombrado a `transfer-reconciliation-utils.ts`. En Linux (CI y Render) nunca falló.
- **INV-01 (corregido):** el importador calculaba el margen restando ITBIS. Ahora es (precio − costo) / precio, sin ITBIS, con prueba 14 % / 15 % / 16 %.
- **FIN-01 (corregido):** el informe de cierre por forma de pago contaba como cobrada una transferencia rechazada. Ahora la cuenta como crédito / contraentrega pendiente, con prueba en `tests/dinero-auditoria.test.ts` (N-4).
- **FIN-02 (pendiente de decisión de la dueña):** verificar transferencias sin escribir «Total del banco». Bloquearlo estorbaría con los envíos (+250/+300/+400), así que no se cambió; la dueña decide si quiere un aviso o un bloqueo.
- **Riesgos no verificados (Resend, rate limit en memoria):** anotados; no se tocan hoy.
- Fallos de integración que ChatGPT PC vio en su entorno (`pg_dump`, Drive, Telegram, DB_UNAVAILABLE) no se reproducen en el CI de GitHub (PostgreSQL 17); quedan como limitaciones de su máquina.

## 2026-10-15 · ChatGPT PC · auditoría integral · rama `nexora-chatgpt-pc` · base `ba5db6d`

- Qué hice:
  - Leí `AGENTS.md`, `CLAUDE.md`, `docs/coordinacion/INSTRUCCIONES_ACTUALES.md` y las secciones 2, 3 y 9 de `docs/coordinacion/TRASPASO_CHATGPT_NUBE.md`.
  - Instalé dependencias, generé Prisma y apliqué las 47 migraciones a una base de pruebas vacía. Después se sembraron datos ficticios y se ejecutaron pruebas contra esa base local aislada. La versión local disponible fue PostgreSQL 18.4 (paquete embedded), no PostgreSQL 17; no se probó una copia preexistente con datos antiguos antes de migrar.
  - Revisé por lectura dinero, inventario, roles/seguridad, auditoría/datos, UI y cobertura. No cambié código de la aplicación.
  - Corrí la suite completa de navegador dos veces con la API local y base de prueba: 141/141 pasan en cada corrida. Los primeros intentos incompletos se debieron a entorno de prueba sin API/`DATABASE_URL`/`SEED_DEMO_PASSWORD`; no cuentan como las dos corridas verdes.
  - No entré a producción ni a Render, no leí ni publiqué secretos y no usé datos reales de clientes.
  - Hallazgos confirmados: dos de severidad alta, uno medio y un bloqueo medio de compilación.
  - No se reporta como defecto el rechazo de cobros COD de la ruta dedicada: la cajera puede cobrar en efectivo desde Créditos pendientes mediante `credit-collections`; la UI limita a efectivo y la API exige caja propia.
  - La rama quedó sin cambios de aplicación; este informe es el único cambio solicitado.
  - La vista web de las e2e usa el `apps/web/dist` que ya existía: `pnpm check` no pudo generar la compilación actual por conflicto de nombres con mayúsculas/minúsculas. Por eso las e2e verdes no certifican el bundle web actual.
  - Queda pendiente volver a probar migración sobre snapshot poblado y resolver los fallos de integración/compilación antes de tomar estos resultados como pase de release.

### Hallazgos confirmados

| ID / severidad | Evidencia | Qué pasa, repro y resultado | Parche propuesto |
|---|---|---|---|
| FIN-01 · Alta | `apps/api/src/reports.ts:1536-1554,1626-1652`; rechazo en `apps/api/src/sales.ts:2373-2419` | Crear una venta completada de RD$700 pagada por transferencia pendiente, cerrar su caja, rechazarla con `/payments/:id/reject` y consultar `/reports/venta-por-forma-pago?cashSessionId=…`. El rechazo aumenta la deuda de la venta RD$700 y marca el pago `rejected`, pero `storeSales` suma todo `entryType='sale'` sin seleccionar ni filtrar `status`; el informe sigue mostrando RD$700 en CHEQUES/TRANSFERENCIA como cobrado. Esperado: transferencia rechazada no debe contarse como cobrada y el saldo debe aparecer como cuenta por cobrar, reconciliando con el cuadre. El test `N-4` de `tests/dinero-auditoria.test.ts:807-848` cubre `/reports/by-payment`, no este reporte de cierre. | Incluir `status` en el agregado/mapeo del reporte y clasificar pagos rechazados como cuenta por cobrar; añadir regresión al endpoint de cierre para venta y abono rechazados y comprobar igualdad con cuadre/dashboard. |
| FIN-02 · Alta | `apps/web/src/TransferReconciliation.tsx:75-86,207-218,340-343`; API `apps/api/src/sales.ts:2209-2245` | En Conciliar transferencias, seleccionar cualquier transferencia y dejar vacío o incorrecto «Total del banco». «Verificar seleccionadas» solo se deshabilita cuando no hay selección o hay envío ocupado; `verifyGroup` manda `{}` a `/payments/:id/verify`. La API marca el pago `ok` sin recibir ni validar el total bancario. Resultado real: una transferencia puede quedar verificada aunque el importe del banco no coincida o ni siquiera se haya escrito. Esperado: impedir confirmar hasta conciliar el total o requerir una excepción explícita y auditada. | Atar la verificación al grupo/importe conciliado; bloquear ausencia o diferencia no autorizada, y registrar total, diferencia, quién autorizó y motivo. Añadir E2E/API para vacío, diferencia y excepción autorizada. |
| INV-01 · Media | `apps/api/src/inventory-import-core.ts:431-470,450-455,882-890,1037-1056` | La regla de negocio define margen `(precio-costo)/precio` sin quitar ITBIS y mínimo 15%. El importador calcula `1 - costo/(precio/(1+ITBIS))`; además, el margen bajo solo se añade a `review`, no a `blocking`, y un producto con precio/costo positivos y precio mayor que costo queda activo. Ejemplo: precio 100, costo 86 = 14% según la regla; el importador indica un margen cercano a −1% sin ITBIS y deja el producto activo/aplicable. Esperado: mostrar 14% y no permitir activar/vender por debajo del mínimo, o exigir autorización de gerente según decisión de negocio. | Usar la fórmula acordada y agregar el margen mínimo a los bloqueos/flujo de autorización, con prueba para 14.99%, 15% y 15.01%. |
| BUILD-01 · Media | `apps/web/src/App.tsx:66`; existen `apps/web/src/TransferReconciliation.tsx` y `apps/web/src/transferReconciliation.ts` | `pnpm check` y `pnpm build` fallan al compilar web. Errores exactos: `src/App.tsx(66,10): error TS2305: Module '"./TransferReconciliation"' has no exported member 'TransferReconciliation'.` y `error TS1261: Already included file name '...\\apps\\web\\src\\transferReconciliation.ts' differs from file name '...\\apps\\web\\src\\TransferReconciliation.ts' only in casing.` También Vite: `"TransferReconciliation" is not exported by "src/transferReconciliation.ts", imported by "src/App.tsx".` Esperado: compilación determinista en Windows y Linux. | Renombrar el helper con nombre no ambiguo (por ejemplo `transfer-reconciliation-utils.ts`) y ajustar imports/tests; luego ejecutar `pnpm check` en filesystem Windows y Linux/CI. |

### Riesgos no verificados (no contados como hallazgos confirmados)

- `apps/api/src/notifications.ts:123-140,774`: el correo Resend usa reintentos sin una cola durable/clave de idempotencia visible. Un timeout ambiguo puede duplicar el correo o un reinicio perderlo; no reproduje aceptación con respuesta perdida ni caída del proceso, por eso queda **no verificado**. Propuesta: outbox durable e idempotencia del proveedor, con pruebas de reinicio y timeout ambiguo.
- `apps/api/src/rate-limit.ts:102-106,169-212`: el contador está en memoria de proceso. Si hay varias instancias, los cupos se repartirían por instancia; no inspeccioné topología/despliegue y no se usó producción, así que el impacto real queda **no verificado**. Propuesta: almacenamiento compartido/atómico y prueba multi-instancia.

### Lo revisado y sin hallazgo confirmado

- Cobros de crédito/contraentrega: bloqueo de venta, saldo pendiente, sucursal, caja del cobrador e idempotencia; cajera en efectivo, tarjeta/transferencia solo administración. La UI de Créditos pendientes usa `credit-collections`; no encontré forma reproducible de cobrar más del saldo, dos veces, una venta anulada o de otra sucursal.
- Caja: el esperado filtra pagos rechazados; las operaciones de cobro/cierre usan candados/validaciones revisados. No confirmé forma de eludir PIN de gerente para la discrepancia de tarjeta.
- Incentivos: atribución al vendedor original, mitad en mayoreo y actualización tras cobros/devoluciones/anulaciones, con pruebas y flujos revisados; sin hallazgo demostrado.
- Inventario: traspasos, conteos, Casa/Tienda, identificación de lote, kardex, reservas de stock y aplicación transaccional del importador; los flujos E2E de Casa, lote, conteo, vista previa y UI pequeña pasaron. No encontré una reproducción de stock negativo o doble recepción.
- Permisos/datos: no confirmé bypass de rol ni IDOR entre sucursales en las rutas inspeccionadas; la bitácora central conserva actor/sucursal y elimina imágenes antes de guardar (`apps/api/src/common.ts:314-348`); no vi hash de PIN/contraseña en las rutas de alta/cambio inspeccionadas. Las pruebas de respaldo/restauración existen, pero la suite de Drive no quedó verde en este entorno.
- Ventas anuladas quedan fuera del informe por producto mediante `s.status='completed'` (`apps/api/src/reports.ts:1467-1471,1511`); el hallazgo FIN-01 es específicamente del informe de cierre por forma de pago.
- En UI, las e2e verificaron 320/390 px, teclado, modales, escaneo, offline y flujo de cierre; no vi doble envío en las rutas cubiertas. No hay E2E del flujo de conciliación bancaria con diferencia.

### Pruebas y fallos

- `pnpm install --frozen-lockfile`: pasó; dependencias al día.
- `pnpm db:generate`: pasó; Prisma Client 6.19.0.
- `pnpm db:migrate`: pasó en base de pruebas vacía; 47 migraciones aplicadas. Después se sembraron 846 ventas de datos ficticios, 60 productos, 228 variantes, 4 usuarios y 3 proveedores para pruebas. No se probó migración encima de una copia poblada anterior.
- `pnpm lint`: pasó.
- `pnpm check`: falló por BUILD-01 (TS2305 y TS1261 arriba); `pnpm build` dio el mismo fallo, y Vite además indicó que el componente no está exportado por el módulo en minúsculas.
- `pnpm test`: 650 pruebas pasaron, 10 omitidas; la suite `tests/warehouses-postgres.test.ts` hizo pasar sus aserciones pero falló la limpieza: `Error: EBUSY: resource busy or locked, rmdir 'C:\\Users\\marco\\AppData\\Local\\Temp\\nexora-warehouse-db-BJhoT9'`.
- Integración (`pnpm exec vitest run --config vitest.integration.config.ts`): `Test Files 3 failed | 18 passed (21)`; `Tests 17 failed | 390 passed (407)`. Fallos exactos observados:
  - `tests/auth-lockout.test.ts`: en el caso de barrido de nombres, 14 peticiones recibieron `503` en vez de los códigos esperados; cuerpo exacto: `{"code":"DB_UNAVAILABLE","message":"El servidor está ocupado y no pudo comprobar tu sesión. Intenta de nuevo en unos segundos.","statusCode":503}`. Causa no aislada; podría ser saturación de esta corrida local.
  - `tests/drive-backup.test.ts` (15 pruebas): entre los mensajes exactos estuvo `lastRun.status:"failed", error:"El servidor no tiene pg_dump instalado."`; otros casos terminaron con `409 {"statusCode":409,"message":"Primero conecta Google Drive."}`. No se configuraron credenciales de Drive; no se usó Google real.
  - `tests/telegram.test.ts`: `Tiempo agotado esperando: aviso pendiente enviado`.
- `node scripts/verify.mjs`: primer intento detenido por `Error: Configura JWT_SECRET con al menos 32 caracteres aleatorios.`; con JWT de prueba local, las integraciones volvieron a fallar y el script informó `Fallaron las pruebas de la API; no se ejecutan las de navegador.` Por ello ejecuté `pnpm test:e2e` directamente.
- E2E de diagnóstico inicial: 131/141, contaminada por API no iniciada (`ECONNREFUSED 127.0.0.1:30131`); otra pasada quedó 136/141 por falta de `DATABASE_URL` en cuatro helpers y 401 en el test de anulación. Se corrigió únicamente el entorno de prueba (conexión local sin contraseña a la base descartable y clave ficticia del seed), no el código.
- E2E final 1: `141 passed (10.4m)`. E2E final 2: `141 passed (11.0m)`. Ambas usaron API local y PostgreSQL local aislado; `apps/web/dist` era el artefacto existente porque la compilación web actual está bloqueada por BUILD-01.
- PostgreSQL 17 no estaba instalado/disponible para esta corrida; el PostgreSQL local aislado fue 18.4. Las migraciones sobre 17 quedan pendientes.

### Diez pruebas de dinero de mayor riesgo que faltan

1. Carrera con dos `operationId` distintos para el mismo saldo restante en `credit-collections`.
2. Dos cobros COD en paralelo con IDs distintos; solo un cobro debe reducir el saldo una vez.
3. Cobro COD con cajera: efectivo entra a su propia caja; rechazar tarjeta/transferencia y caja ajena.
4. `installments` concurrentes cerca del saldo cero, con dos operaciones distintas.
5. Último abono y cierre de caja simultáneos; el cierre y sus totales deben ser consistentes.
6. Cobro simultáneo con devolución o anulación; ninguna ruta debe reabrir/cerrar deuda incorrectamente.
7. Verificación bancaria con importe vacío, menor, mayor y override autorizado con nota.
8. Rechazo de transferencia y reporte de cierre por caja/sucursal en la misma prueba, comparado con cuadre.
9. Carrera entre verificar, rechazar y corregir una misma transferencia.
10. Resend: proveedor acepta y se pierde respuesta, además de reinicio entre envío y confirmación; comprobar cero duplicados y cero avisos perdidos.

### Qué falta

- Corregir FIN-01, FIN-02, INV-01 y BUILD-01 en commits separados y añadir regresiones antes de cualquier despliegue.
- Repetir integración resolviendo `pg_dump`/restauración de prueba, latencia/DB_UNAVAILABLE y espera de Telegram; comprobar PostgreSQL 17 y migración sobre snapshot poblado.
- Confirmar visualmente conciliación bancaria y resolver los diez huecos de cobertura de dinero priorizados.
- La rama no se desplegó. Este informe se publica únicamente en `nexora-chatgpt-pc`; no se modifica `nexora-cloud`.

## 2026-10-15 · ChatGPT PC · rama `nexora-chatgpt-pc` · base `b7feeda`

- Qué hice:
  - Corrí `pnpm install`, `pnpm db:generate`, `pnpm db:migrate` y `pnpm check` con PostgreSQL local de prueba; las 47 migraciones se aplicaron a bases locales descartables, incluida una base vacía y otra sembrada. No se usó producción ni se cambiaron claves del proyecto.
  - Corrí `node scripts/verify.mjs` con integraciones PostgreSQL. El verificador se detuvo al fallar integraciones y por eso no alcanzó su fase E2E; corrí después las E2E directamente dos veces.
  - Arreglé una prueba E2E en un commit independiente: `2902a03 test: fix singular void-request assertion`. La UI producía «1 solicitud de anulación pendiente» y la regex solo aceptaba la forma plural/incorrecta. Cambié la expresión a `/solicitud(?:es)? de anulación pendiente(?:s)?/`; no se relajó el texto requerido ni se añadió espera temporal.
  - Hice al final la revisión de solo lectura de dinero solicitada. No cambié lógica de API.
- Qué pasó (pruebas que pasan y que fallan, con el texto exacto del error):
  - `pnpm install`: pasó.
  - `pnpm db:generate`: pasó.
  - `pnpm db:migrate`: pasó; aplicó 47 migraciones en PostgreSQL local.
  - `pnpm check`, también repetido después del commit de prueba: pasó. Salida final: `Test Files 67 passed | 1 skipped (68)` y `Tests 646 passed | 10 skipped (656)`. Typecheck, ESLint, build web y build API terminaron con código 0. Vite emitió una advertencia de chunk >500 kB, no un fallo.
  - Integración vía `node scripts/verify.mjs`: no quedó verde. En la corrida con base sembrada y cliente de respaldo configurado, resumen: `Test Files 4 failed | 17 passed (21)` y `Tests 8 failed | 398 passed (406)`. Fallos exactos:
    1. `tests/api.test.ts > Alertas de negocio y consistencia contable > devolución del período resta costo solo cuando reingresa y cuadra con dashboard`: `AssertionError: expected 200 to be less than or equal to 0.02` (`tests/api.test.ts:2232:7`; el desfase de costo observado fue RD$200).
    2. `tests/caja-fondo-sugerido.test.ts > W8 · fondo sugerido por persona > cada persona recibe su propio último cierre, con respaldo en el equipo y luego 0`: `/cash-sessions/bd3bffda-9dcd-4900-aff5-2aa2593d7b0a/close: 409 {"statusCode":409,"message":"Este registro no cumple una regla de integridad de la base de datos (cash_session_closed_after_opened) y no se puede modificar así. Si es un registro antiguo, pide a soporte que lo revise y lo corrija (consulta de violaciones en docs/MIGRACIONES_SEGURAS.md).","code":"CONSTRAINT_VIOLATION"}`.
    3. `tests/drive-backup.test.ts > Respaldo a Google Drive · respaldos > ruta feliz: cifra, sube por partes (con un corte), verifica y se restaura en una base nueva`: `AssertionError: No se encontró pg_restore. Agrega PostgreSQL al PATH o indica PG_RESTORE_BIN. : expected 1 to be +0` (`tests/drive-backup.test.ts:842:46`). Este fallo fue configuración local: el primer reintento tenía `PG_DUMP_BIN` pero no `PG_RESTORE_BIN`; el E2E local sí arrancó con ambos binarios. La suite de integración no se volvió a correr con ambos configurados.
-    4–8. Cinco casos de `tests/offline-review-api.test.ts` (gerencia descarta venta de otra cajera, venta ya existente en servidor, reenvío de N-M1, efecto de stock/caja de M-6 y rechazo de sesión guardada como evidencia): cada uno esperaba `/stock/i`, pero recibió exactamente `La venta offline no corresponde al horario de esta caja.` (aserción común en `tests/offline-review-api.test.ts:152:37`).
  - En una corrida de diagnóstico anterior, `tests/dinero-auditoria.test.ts` reportó una vez `AssertionError: expected 409 to be less than 300` (`tests/dinero-auditoria.test.ts:314:57`, A-2); no se reprodujo con base limpia. El primer intento de Drive también falló porque no encontraba `pg_dump` y algunas pruebas respondieron `409 "Primero conecta Google Drive"`; tras configurar `PG_DUMP_BIN`, el caso de restauración quedó reducido al error de `PG_RESTORE_BIN` listado arriba.
  - E2E, primera corrida válida (141 casos): `140 passed`, `1 failed (8.5m)`. Fallo: `tests/e2e/solicitud-anulacion.spec.ts:56:5`, mensaje exacto: `Error: expect(locator).toContainText(expected) failed`; esperado `/solicitudes? de anulación pendientes?/`; recibido `"1 solicitud de anulación pendienteRevisa la venta antes de aprobar o rechazar.Revisar solicitudesFactura FS-0000857 · E2E Anulación mv90hm4pAnular venta"`; timeout 5000 ms. Corregí la regex en el commit `2902a03`.
  - E2E, segunda corrida completa después del arreglo: `141 passed (8.8m)`, código 0. `D-01` también pasó; no hubo esperas fijas nuevas ni pruebas omitidas.
  - Revisión de dinero (solo lectura):
    - **M-PC-01 · P2 — cobros con tarjeta/transferencia por rutas alternas:** `apps/api/src/sales.ts:2871-2894` expone `installments` y `cod-collections` con `@Permit("*")`; `collectLine` acepta tarjeta/transferencia en `apps/api/src/sales.ts:3645-3679` y no exige caja para esos métodos (`3609-3613`). El endpoint nuevo `credit-collections` sí bloquea tarjeta/transferencia a quien no tiene `sale:manage` (`3519-3527`), pero `credit-accounts/:id/collections` también tiene `@Permit("*")` (`3199-3202`) y llama a `collectLine` (`3294-3307`). Por tanto, una cajera autenticada puede registrar esos medios por las rutas alternas, fuera de la caja. Efectivo sí exige caja propia abierta: `3609-3613`, y `cashLock` limita sucursal/propietario/equipo (`apps/api/src/sales.ts:427-467`). Las ventas anuladas y de otra sucursal se rechazan (`3614-3617`); las devueltas solo permiten cobrar cualquier saldo que realmente quede. El mismo `operationId`/UUID es idempotente, el saldo se bloquea y valida; un ID nuevo se considera un cobro nuevo y puede repetir un abono parcial mientras exista saldo, aunque la suma no puede superar el saldo pendiente (`apps/api/src/sales.ts:3528-3548`, `3614-3639`).
    - **M-PC-02 · P2 — reporte de cierre difiere tras transferencia rechazada:** el cuadre excluye pagos `rejected` (`apps/api/src/cash.ts:261-269`) y el dashboard/reporte general reclasifica una transferencia rechazada como crédito (el test N-4 de `tests/dinero-auditoria.test.ts:807-846` lo cubre). Sin embargo, el reporte de cierre `venta-por-forma-pago` agrupa por `method` sin filtrar `status` (`apps/api/src/reports.ts:1535-1554`), y su consulta incluye ventas `completed` (`1467-1471`). Si se rechaza una transferencia, ese reporte aún la muestra bajo Transferencia, mientras el cuadre la excluye y la deuda pasa a crédito; no cuadran. Ambos reportes de cierre sí excluyen ventas anuladas porque la consulta común exige `s.status = 'completed'` (`apps/api/src/reports.ts:1467-1469`).
    - **M-PC-03 · P3 — correo Resend puede duplicarse con respuesta ambigua:** `emailWithRetry` reintenta 3 veces (`apps/api/src/notifications.ts:122-133`) sin clave de idempotencia del proveedor; un timeout tras aceptación puede enviar duplicado. La clave API no se imprime en la ruta normal: el error del proveedor se sanitiza con el secreto (`apps/api/src/notifications.ts:105-117`). Riesgo menor: `sanitizeError` oculta tokens y URLs pero no anonimiza explícitamente correos/teléfonos que vinieran dentro del mensaje del proveedor (`154-168`).
    - **Sin hallazgo de bypass de PIN para cajera al cerrar:** el cierre requiere terminal y permiso `cash:write` (`apps/api/src/cash.ts:923-926`), `cashLock` restringe a la caja propia salvo `sale:manage` (`apps/api/src/sales.ts:427-467`), y una diferencia de tarjeta exige PIN para quien no gestiona ventas (`apps/api/src/cash.ts:1006-1023`). Las transferencias contadas son las calculadas por el servidor (`987-988`). Un administrador con `sale:manage` puede cerrar la caja de otra persona sin PIN de diferencia; es el flujo de emergencia previsto y queda auditado como `close_on_behalf` (`apps/api/src/cash.ts:1050-1065`), no es una vía de la cajera.
    - **Incentivos: sin hallazgo en lo revisado:** el origen conserva `Sale.sellerId`, tarifa y marca de mayoreo al registrar (`apps/api/src/incentives.ts:270-338`); el incentivo se acredita progresivamente al vendedor original y `incentiveAmount` aplica el factor mayorista (`445-552`). Verificar transferencia sincroniza al cobrarse; rechazarla revierte lo que no quedó pagado (`apps/api/src/sales.ts:2138-2181`, `2331-2345`); devoluciones/anulaciones generan reversos (`apps/api/src/incentives.ts:351-441`, `461-552`).
- Qué falta o necesita decisión de la dueña:
  - Corregir o ajustar con fixture determinista los 7 fallos de integración no relacionados con `pg_restore` y volver a ejecutar la integración completa; no he cambiado código de negocio ni pruebas de integración.
  - Ejecutar `node scripts/verify.mjs` hasta que integración y su fase E2E queden verdes. Las E2E directas sí pasaron en la segunda corrida.
  - Decidir si se deben prohibir a cajeras los cobros de tarjeta/transferencia en `installments`, `cod-collections` y `credit-accounts/:id/collections`, y si se quiere una detección de doble abono parcial con un nuevo ID.
  - Corregir el mapeo de transferencias rechazadas en el reporte de cierre y definir idempotencia/reintentos de Resend.
  - Resultado entregado localmente; no hice `git push` ni PR porque la dueña aclaró que por ahora todo se trabaja en casa. El último commit local de código de prueba es `2902a03`; el documento queda en el siguiente commit local.

## Plantilla

**Fecha · asistente (NUBE o PC) · rama · commit**

- Qué hice:
- Qué pasó (pruebas que pasan y que fallan, con el texto exacto del error):
- Qué falta o necesita decisión de la dueña:

## 2026-11-12 · ChatGPT NUBE · `chatgpt-nube/fix-e2e-12nov` · `11e7f77c`, `6e770d8f`

- **Qué hice:** corregí la causa común de los cuatro E2E rojos de `verify` en `b217f7ff`. A 1280 px, la barra lateral, el carrito y las acciones comprimían el campo «Buscar productos» hasta 0 px. En 901–1400 px la búsqueda ahora ocupa una segunda fila; en monitores de poca altura las miniaturas se compactan para conservar catálogo y «Cobrar» completos. Añadí una regresión que exige que el campo sea visible y mida al menos 120 px en 1280, 1366, 1536 y 1024 px.
- **Prueba que falló antes:** el caso nuevo de `tests/e2e/pos-pantalla.spec.ts` falló en 1280×720 con `Expected: visible`, `Received: hidden` para `getByLabel('Buscar productos')`. Era el mismo síntoma de `caja-web`, `cuatro-cajas`, `incentivos` y `stock-en-vivo`.
- **Pruebas después:** `pos-pantalla.spec.ts` pasó **16/16**; las cuatro suites afectadas pasaron **16/16**; la repetición focal pasó **5/5**; `pnpm check` pasó con typecheck, ESLint, **116 archivos/1,027 pruebas** y builds web/API verdes (1 archivo/10 pruebas omitidos por condiciones existentes). `git diff --check` pasó.
- **Autoauditoría:** el commit solo cambia CSS responsivo y una aserción E2E. No cambia ventas, caja, precios, dinero, inventario, permisos, API, migraciones ni datos. Verifiqué que no haya desborde horizontal, que catálogo/carrito permanezcan visibles y que «Cobrar» siga dentro de la ventana. No se accedió a producción, Render, credenciales o la base de la tienda.
- **Primer CI remoto:** el [run 43154863946](https://github.com/marcosfeliz28/awesome-outbid/actions/runs/43154863946) de `c3949d9f` dejó `windows-installer` y `render-images` verdes. `verify` pasó los cuatro E2E originales y 154/155 E2E, pero falló la regresión visual nueva en 1280×720: `inside(".product-card")` esperaba `true` y recibió `false`. Era un margen vertical de pocos píxeles dependiente del renderizado del runner. Compacté la miniatura de poca altura de 3:2 a 16:9 en `6e770d8f`; después el caso pasó 3/3, `pos-pantalla.spec.ts` 16/16 y `pnpm check` volvió a pasar con 1,027 pruebas.
- **CI y artefacto:** pendiente comprobar los tres trabajos del nuevo último SHA. El CI Windows de `c3949d9f` generó `Nexora-POS-Setup-0.1.1-prueba` de **141,781,785 bytes**. No se certifica Windows-Smoke desde Linux.
- **Bloqueo actual:** ninguno para publicar y ejecutar el CI nuevo. La prueba real del instalador en Windows queda en el carril de ChatGPT PC/PC MarcosFeliz.

## 2026-11-08 · ChatGPT NUBE · `chatgpt-nube/asistente-analista`

- **Qué hice:** escribí la especificación del Asistente analista, un conjunto determinista de 100 preguntas con respuesta/cálculo esperado y la estimación de costo/cuotas. El detalle y la autoauditoría están en `docs/coordinacion/RESULTADOS_CHATGPT_NUBE.md`.
- **Qué pasó:** la comprobación previa falló porque no existían los tres entregables; después pasaron existencia, contenido, conteo de 100 IDs únicos, controles de seguridad y `git diff --check`. Después de instalar desde el lockfile y generar el cliente Prisma local (sin conectar una base), `pnpm check` pasó: 112 archivos/984 pruebas, 1 archivo/10 pruebas omitidos, typecheck, lint y builds verdes.
- **Qué falta o necesita decisión de la dueña:** no hace falta una decisión para integrar estos documentos. Antes de implementar se necesitan costos no IA para certificar margen total y, después del piloto, mediciones reales de tokens/costo P95. Sin despliegue ni acceso a producción.

## 2026-10-15 · ChatGPT NUBE · `nexora-chatgpt-nube` · `ac3ba19`…`6634a1a`

- **Qué hice:** pantalla «Conciliar transferencias» visible solo para administración. Endpoint de lectura `GET /payments/pending-transfers` con permiso `sale:manage`, filtrado por sucursal y fecha de República Dominicana. Agrupa BHD, Popular, Banreservas y otros; muestra factura, cliente, cajera, monto y referencia. Selección múltiple, total por banco, diferencia, verificación secuencial usando el endpoint existente y resultado por pago; rechazo con motivo mediante el endpoint existente. CSV con protección contra fórmulas. Corregí la prueba para usar la fecha real del pago (`9d5757c`) y el reinicio de totales al cambiar de fecha (`3ebd886`). No cambié `verify`, `reject`, importes, inventario ni producción.
- **Regresión:** antes de implementar, `pnpm exec vitest run tests/conciliar-transferencias.test.ts` falló con `Error: Cannot find module '../apps/web/src/transferReconciliation'`. Después: 4/4 pruebas pasan. Cubren alcance de lectura, permiso declarado, fecha imposible, centavos, agrupación, CSV y errores individuales durante la verificación. La prueba de integración con API real (vendedora sin permiso, sucursal ajena, filtro de fecha y desaparición tras verificar/rechazar) se ejecutó con PostgreSQL en CI.
- **Pruebas locales:** `pnpm check` terminó con código 0: typecheck, lint, 651 pruebas pasadas (9 omitidas por las condiciones existentes) y build web/API. `git diff --check` pasó. Captura a 320 px y prueba manual en celular/teclado quedan pendientes.
- **CI del commit `6634a1a`:** [ejecución 38693275833](https://github.com/marcosfeliz28/awesome-outbid/actions/runs/38693275833). El primer intento aprobó `windows-installer` y `render-images`, pero falló `verify` en una prueba ajena a conciliación: `tests/password-account.test.ts:653:24` — `AssertionError: expected [ 400, 401 ] to include 404`. Se repitió **solo el trabajo fallido, sin cambiar ni relajar código o pruebas**; terminó en verde junto con los otros dos. En la repetición: `pnpm check` 657 pruebas pasadas, 3 omitidas; integración de API 407 pasadas, incluida `tests/void-requests-api.test.ts` (11/11); `tests/password-account.test.ts` 22/22. La pantalla no se ha desplegado.
- **AUTOAUDITORÍA:** revisé selección múltiple con centavos `0.10 + 0.20`, CSV con campos que empiezan por `=` o `+`, validación de fecha y exclusión de datos de costo. Contraste calculado de texto secundario sobre tarjeta clara: 4,56:1; estados de éxito/error: ≥5,31:1 en tema claro y ≥6,20:1 en tema oscuro. Botones e inputs miden al menos 44 px por los estilos comunes. El backend filtra por sucursal y el frontend impide doble envío durante el lote; la prueba contra otra sucursal y una vendedora pasó en CI. El total del banco es comparativo: una diferencia visible no bloquea la verificación de facturas individuales. No se ha probado simultaneidad real ni el flujo en un teléfono físico. Los únicos cambios en caja se producen al llamar los endpoints actuales, sin modificar sus reglas; no se tocó kardex, incentivos, créditos ni cola offline.
- **Qué falta:** la prueba manual en celular real y con teclado, y que Claude revise e integre la rama. La repetición del CI probó `6634a1a`; este cambio documental requiere confirmar los tres trabajos en el nuevo último commit. No requiere decisión de negocio para esta pantalla.

## 2026-10-15 · pedido pendiente para ChatGPT PC

Baja `nexora-cloud` y corre con PostgreSQL: `tests/credito-api.test.ts`, `tests/api.test.ts`, `tests/dinero-auditoria.test.ts` y `tests/caja-web-ticket.test.ts`. No cambies código. Anota abajo cuáles pasan, cuáles fallan y el texto exacto de cada fallo.

## 2026-10-18 · ChatGPT NUBE · `nexora-chatgpt-nube` · validación local Windows

- **Qué hice:** la implementación del mensajero ya estaba publicada en esta rama (`f182212`) y descrita arriba; no añadí una segunda migración ni dupliqué la función. Incorporé el último commit de `origin/nexora-cloud` (`74441b2`), conservando la E2E aislada que crea cajera y caja propias. La resolución mantuvo las credenciales temporales aleatorias y el cambio de contraseña de prueba; no se usaron credenciales reales.
- **Fallo observado y arreglo de prueba:** tras `pnpm db:generate`, la primera corrida de `pnpm check` falló al limpiar dos PostgreSQL temporales en Windows: `Error: EBUSY: resource busy or locked, rmdir 'C:\Users\marco\AppData\Local\Temp\nexora-courier-db-VMFl8q'` y `Error: EBUSY: resource busy or locked, rmdir 'C:\Users\marco\AppData\Local\Temp\nexora-warehouse-db-UogjFH'`. Añadí reintentos acotados (`maxRetries: 12`, `retryDelay: 250`) en la limpieza de ambas pruebas, sin relajar aserciones ni omitir pruebas.
- **Regresión:** `pnpm exec vitest run tests/courier-migration-postgres.test.ts tests/warehouses-postgres.test.ts` pasó **5/5** tras el cambio. Antes fallaba la limpieza (`EBUSY`) en ambas suites dentro de `pnpm check`.
- **Verificación local final:** `pnpm db:generate` pasó y `pnpm check` terminó con código 0: **70 archivos de prueba pasaron, 1 omitido; 656 pruebas pasaron, 10 omitidas**. Typecheck, ESLint, build web y build API pasaron. Vite mostró únicamente la advertencia de chunk >500 kB.
- **CI y publicación:** CI de GitHub para `f182212` terminó verde en `windows-installer`, `verify` y `render-images`: [ejecución 38770399538](https://github.com/marcosfeliz28/awesome-outbid/actions/runs/38770399538). Ese CI es anterior a la integración de `74441b2` y a este arreglo; los cambios de esta sección requieren publicar el commit y confirmar un nuevo CI antes de considerarlos verificados remotamente.
- **Qué falta:** publicar este arreglo en `nexora-chatgpt-nube` y verificar que los tres trabajos del nuevo SHA queden verdes. No se desplegó ni se accedió a producción.

## 2026-11-07 · ChatGPT NUBE · `chatgpt-nube/precios-ia-7nov` · `f9cc85e5`

- **Qué hice:** verifiqué los modelos `claude-opus-5-5`, `claude-sonnet-5-5` y `claude-haiku-5-5` en la [página oficial de precios de Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), consultada el 7-nov-2026. Cargué sus tarifas globales por millón de tokens en `apps/api/src/ai-prices.ts`. El medidor distingue entrada, salida, lectura de caché, escritura de 5 minutos y escritura de 1 hora. Para Haiku 5.5 aplica el precio superior únicamente cuando el prompt —incluidas lecturas y escrituras de caché— supera 100,000 tokens.
- **Regresión que falló antes:** `pnpm exec vitest run tests/ai-usage.test.ts` dio `4 failed | 4 passed`. Entre los fallos exactos: `expected null to be 13.6`, `expected null to be 0.0105` y la tabla tenía `input: null, output: null` en vez de los precios oficiales.
- **Después del cambio:** las pruebas focales `tests/ai-usage.test.ts` y `tests/assistant-unit.test.ts` pasaron **31/31**. `pnpm check` terminó con código 0: typecheck, ESLint, **982 pruebas pasadas y 10 omitidas**, build web y build API. La advertencia existente de Vite sobre chunks mayores de 500 kB no fue un fallo y no está relacionada con esta tarea.
- **AUTOAUDITORÍA:** comprobé los tres modelos y cada categoría de precio contra la fuente oficial; límite exacto de 100,000 y tramo `>100,000`; que las cachés cuentan para ese límite; modelo desconocido; desglose de caché ausente o inconsistente; persistencia del costo calculado; y que una tabla temporal de prueba se limpia aunque falle una aserción. No se cambió la base, ventas, caja, inventario, incentivos, permisos, datos personales ni cola offline. Si una respuesta antigua trae escrituras de caché sin distinguir 5 minutos/1 hora, el costo queda `null`: asignarle una tarifa sería inventar. Las tarifas documentadas son de enrutamiento global; no se activó ni probó el recargo opcional de inferencia solo en EE. UU.
- **Qué falta:** publicación de esta rama y los tres CI del último commit documental. Los precios externos pueden cambiar; deben volver a verificarse en la misma fuente antes de cambiar planes o cobrar a clientes. No se desplegó ni se accedió a Render, producción, credenciales o la base de la tienda.

## 2026-11-07 · ChatGPT NUBE · `chatgpt-nube/auditoria-flaky-password`

- **Qué hice:** audité `security.ts` después del arreglo `5815b56e` para comprobar si `updateMany`/`upsert` permite saltarse el bloqueo de fuerza bruta. No encontré un bypass explotable. Añadí una regresión 29→30→31 y dejé el análisis detallado en `docs/coordinacion/RESULTADOS_CHATGPT_NUBE.md`.
- **Qué pasó:** antes del arreglo, la suite focal falla 3/3 con `Error: P2025`; después pasa 3/3 y demuestra que el intento 30 recrea el cupo bloqueado y el 31 no compara la contraseña. `pnpm check` terminó con código 0: typecheck, ESLint, 112 archivos pasaron y 1 se omitió; 985 pruebas pasaron y 10 se omitieron; builds web/API correctos. Vite mostró la advertencia existente de chunk mayor de 500 kB, no un fallo.
- **Qué falta:** publicar el commit final y confirmar `verify`, `windows-installer` y `render-images` en verde. No se desplegó ni se tocó Render, producción, credenciales o la base de la tienda.

## 2026-11-12 · ChatGPT PC · línea base de pantallas

- **Pieza y rama:** piezas 1 y 2 de `ORDEN_CHATGPT_PC_MEJORAS_12NOV.md`; `chatgpt-pc/linea-base-12nov`. Base observada `a251637415a031b888d4d95ed4546586c1417dbe`. Entrega de informe y 72 capturas: **`54ab675d41e4d373e52e1df67df7d68659fd5b07`**.
- **Qué hice:** recorrido manual en Edge sobre Windows 11 Pro con una aplicación/base locales descartables y usuarios demo cajera, gerente y dueña. Viewports solicitados 1366×900 y 390×844; el informe indica también las dimensiones reales que devolvió el capturador. C1, C13, C15 y títulos C12 en los tres roles; C6/C9 como cajera; D5/D11 como dueña. Tres ventas demo completadas, sin mensajes externos, impresión ni datos de tienda real. Informe: `docs/validacion/LINEA_BASE_MEJORAS_12NOV.md`.
- **Comandos y resultado:** `pnpm install --offline --frozen-lockfile`, `pnpm db:generate`, migraciones sobre base vacía, seed y `pnpm build`: correctos. `git diff --check` y comprobación del alcance documental: correctos. No se repitieron `pnpm check`, integración ni E2E porque esta pieza no cambia código de la aplicación y no sustituye el CI existente.
- **Hallazgos:** F12 sin cliente requiere elegir cliente y otro F12 (3 acciones hasta abrir cobro). Cajera recibe aviso de PIN al 11 % al abrir cobro; gerente solo después de intentar finalizar, con rechazo del servidor; dueña sí completa 11 % sin PIN. No se alteró ninguna aprobación. Existencia 1 rechaza cantidad 2 con «Stock insuficiente.». Solicitudes muestra `cash`, frente a «Efectivo» en Ventas. Roles/bitácora conservan códigos internos. IA apagada: bloque «Uso y costo de IA» sin uso, sin menú «Preguntar a Norexos».
- **BLOQUEADA C14:** no hay webcam física operativa; solo dispositivo virtual Camera AI Effect Opt-in con estado Error. No se concedieron permisos ni se cambiaron protecciones. Falta webcam y tres códigos físicos para probar continuidad/sonido.
- **Pendientes condicionados:** recorrido DESPUÉS cuando se anuncie una fase desplegada; instalador de esa fase en Windows limpio/VM. El navegador de esta PC no certifica una instalación limpia ni firma. D12 se entrega por otra pieza, sin duplicarlo aquí.
- **Limpieza y límites:** pestañas propias cerradas, viewport restablecido, API/Vite/PostgreSQL propios detenidos y puertos de prueba sin listeners. Solo documentos/capturas; ningún cambio en `apps/**`, `tests/e2e/**`, producción, Render, secretos, permisos o reglas de dinero. Sin despliegue ni gastos.
