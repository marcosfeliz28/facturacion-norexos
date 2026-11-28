# MACGEN · integración candidata de Inicio V3.8

**Base:** `claude/tienda-macgen-v3` en `49186843`. **Rama:** `dot/macgen-v3-8-integration`. **Estado:** preparada para PR borrador y auditoría de Cloud; no fusionada ni publicada.

Marcos identificó expresamente «Pantalla de carga (V3.8)» como la imagen y guía que quiere e indicó integrarla. V3.7 con los productos ya tenía su visto bueno visual. La carga V3.8 es temporal: muestra esqueletos abstractos mientras llega el catálogo y luego aparece Inicio con las fotos auténticas y la plataforma central de hasta 20.

## Alcance exacto

- `apps/tienda/src/App.tsx`: esqueleto de espera de Inicio, `role=status`, pie legal al resolver el catálogo y navegación inferior móvil de V3.7.
- `apps/tienda/src/router.tsx`: pasa `aria-current` y nombre accesible de los enlaces.
- `apps/tienda/src/styles.css`: reserva del primer viewport, esqueleto CSS sin animación, cuatro temas y barra móvil con zona segura.
- **Sin cambios** en `catalog.json`, fotos, `api.ts`, `cart.ts`, `orders.ts`, precios, variantes, inventario, pagos o facturación. Las diferencias previas de `pages.tsx` y `SelectionStage.tsx` en la rama de Cloud se conservaron.

## Regresión antes y después

Con el catálogo retenido 200 ms en Chrome aislado, el `main` de la base mostraba solo «Cargando» y movía el pie: CLS observado 0,0895 a 390 px y 0,9 a 1440 px (`qa-cls-base.json`). Tras el cambio, el CLS **del primer viewport medido** fue 0 a 320, 390, 768 y 1440 px (`qa-cls-integrado.json`). La altura total de la página sí aumenta al llegar los productos; esta medición no promete estabilidad en todo el recorrido ni en producción.

QA de Inicio cargado: 32 combinaciones de cuatro temas × 320/390/768/1440 px × 0/20 seleccionados. En cada caso se decodificaron 8/8 o 28/28 fotos del snapshot, sin desbordes ni errores JS; navegación, foco y pie correctos (`qa-v3.8.json`). Las capturas de los cuatro temas móviles, vista de carga y escritorio están en esta carpeta. La auditoría independiente no encontró regresión bloqueante.

`npm run build` y `npm run test` en `apps/tienda`: correctos, 72/72 pruebas. ESLint focal de `App.tsx` y `router.tsx`: correcto. Se instalaron dependencias desde `pnpm-lock.yaml` y se generó el cliente Prisma local para intentar `pnpm check`: los cinco paquetes completaron typecheck, pero el lint global se detuvo en **cinco errores preexistentes** de `apps/tienda/scripts/catalog-lib.mjs` (`no-constant-binary-expression`, líneas 168, 169, 171, 173 y 187). Ese archivo no está modificado por esta rama; C-009 del canal coordina su corrección. El gate global aún no acredita tests/build posteriores a lint ni publicación.

## Revisión y continuidad

Biblioteca guarda la versión editable y los cuatro temas completos en `/MACGEN - Diseños de Inicio/Inicio V3.8 carga estable en revisión`. Las siguientes fases toman la composición, luz, profundidad ligera, color fiel, CTA verde y lectura móvil como guía; ninguna pantalla no mostrada obtiene aprobación automática. Cloud audita, fusiona y despliega cuando sus gates correspondan.
