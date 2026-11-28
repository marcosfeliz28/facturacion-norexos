# Resultados de la suite corrida aquí (Linux sin runner de la PC), 28-nov-2026

Base: `origin/claude/producto-integracion` (1d775e1e) + merge de `origin/claude/producto-licencias-1` (sin conflictos). Entorno: Linux x64, Node 22.23.4 (el repo pide >=24; solo avisa), pnpm 11.19.0, 4 CPU, TZ=UTC, usuario sin privilegios `nexuser`, PostgreSQL embebido 18.4. Horas en UTC.

## Preparación (sin root para las pruebas)

```
useradd -m nexuser; chown -R nexuser <worktree>
pnpm install --frozen-lockfile --ignore-scripts --store-dir /tmp/.pnpm-store
pnpm rebuild prisma @prisma/client @prisma/engines esbuild @embedded-postgres/linux-x64 embedded-postgres
pnpm --filter @fitstore/api db:generate
```

Trampas encontradas (para quien repita esto):

1. `apps/api/node_modules` y `apps/web/node_modules` están **versionados como symlinks** a `/home/user/awesome-outbid/...` (`git ls-files -s` los muestra como 120000). `pnpm install` falla con EACCES al enlazar a través de ellos. Se borraron solo en el worktree y no se confirman. Conviene sacarlos del índice (`git rm --cached`) y añadirlos a `.gitignore`.
2. `nexuser` no puede leer `/root/.ccr/ca-bundle.crt`: se copió el CA a `/tmp` y se exportó `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` y `HTTPS_PROXY`.
3. Hace falta `git config --global --add safe.directory <worktree>` para `nexuser` (si no, `instalador-codificacion.test.ts` falla con «dubious ownership»).
4. Las suites de integración (`vitest.integration.config.ts`) exigen un worktree **sin `.env`** (`gv-adversarial-independiente`) y `apps/api/dist` compilado (`pnpm --filter @fitstore/api build`) porque varias pruebas arrancan `dist/main.js`. Las variables se pasan por entorno.
5. Las suites de integración se corren contra una base nueva: `api.test.ts` no es repetible sobre una base ya usada (409 «Ya existe un registro», cuadres que ya no coinciden). Es del diseño de la prueba, no un fallo.

## Comandos y resultados por grupo

| Grupo | Comando | Inicio–fin | Resultado |
| --- | --- | --- | --- |
| Typecheck | `pnpm typecheck` (tsc en shared, ui, api, web) | 12:41:57–12:42:15 | OK, 0 errores |
| Lint | `pnpm lint` | 12:42:20–12:42:34 (y repetido tras el arreglo) | Antes: 15 errores (ver fallas). Después: 0 |
| G1 unitarios | `vitest run --exclude "**/*postgres*"` | 12:43:09–12:44:02 (52 s) | 266 archivos: 263 passed, 2 failed, 1 skipped. 1794 pruebas: 1782 passed, 2 failed, 10 skipped. Las 2 fallas se resolvieron (ver fallas); tras el arreglo, 0 fallas |
| G2 `*-postgres` (aislamiento/RLS, tenants, licencias, cajas, ventas, descuentos, N-12, reportes, inventario del producto) | `vitest run postgres` | 12:45:05–12:48:07 (182 s) | 67 archivos passed, 226 pruebas passed, 0 failed, 0 skipped |
| Licencias paso 1 (comprobación aislada) | `vitest run tests/licencias-paso1-postgres.test.ts tests/product-tenants-postgres.test.ts tests/license-trust-keys.test.ts` | tras el merge | 3 archivos, 8 pruebas passed (82 tablas con RLS y `tenantId`) |
| G1+G2 | | | = las 333 suites de `vitest.config.ts` (`pnpm test`) |
| G3 integración de la tienda contra API real (:3001, base embebida nueva: dinero, ventas, cajas, descuentos, ofertas, reportes, inventario, crédito, incentivos) | `vitest run --config vitest.integration.config.ts` con la API (`tsx src/main.ts`) | 13:01:05–13:13:46 (12 min 41 s) | 46 archivos: 41 passed, 5 con fallas de entorno (siguiente fila). 644 pruebas: 560 passed, 2 failed, 82 skipped (skipped por las propias suites; no se desglosaron) |
| G3b repetición de los 5 archivos fallidos, con `dist` compilado y sin `.env` | `vitest run --config vitest.integration.config.ts <5 archivos>` | 13:13:55–13:22:15 | gv-adversarial-independiente, telegram, auth-lockout y los 3 casos «Ronda 9/secretos» de api: passed. `drive-backup`: 15 failed (pg_dump 16 vs servidor 18). `api.test.ts`: 6 failed por base ya usada |
| G3d `api.test.ts` sobre base nueva | `vitest run --config vitest.integration.config.ts tests/api.test.ts` | 13:29:26–13:35:04 | 182 passed, 0 failed |

Resultado neto en G3: todo verde salvo `tests/drive-backup.test.ts` (no ejecutable aquí, ver abajo). Dinero (ventas, descuentos, ofertas N-12, cajas, reportes, inventario) no tiene ninguna falla atribuible a la rama.

## Fallas y causa

| Prueba | Causa | Acción |
| --- | --- | --- |
| `eslint` (15 errores: `instalador/tests/license-key-guard.test.mjs`, `instalador/tools/license-key-guard.mjs`, `scripts/lib/candado-base.mjs`, `scripts/qa-carga-cajas.mjs`) | De `producto-integracion` (merges de licencias-5 y del candado de base), **no** del merge de licencias-1. Archivos `.mjs` nuevos sin globales (`URL`, `process`, `performance`) en `eslint.config.mjs` y un `sleep` sin uso en `qa-carga-cajas.mjs` | Arreglado: `eslint.config.mjs` añade esas rutas y `performance` al bloque de globales de Node; se quitó el `sleep` sin uso. No toca reglas de dinero. `pnpm lint` queda en 0 |
| `tests/cloud-deploy.test.ts` «compila el instalador en Windows y lo sube 7 días» | El commit 2dd15f62 (instalador, CI compila el .exe del producto) agregó `refs/heads/producto-nexora` a la condición del job `windows-installer` de `ci.yml` y la prueba quedó con el texto viejo. Está en integración, no en el merge de licencias; en `producto-runner-propio` la prueba pasa porque ese `ci.yml` no tiene el cambio | Arreglado: la prueba espera ahora la condición con `producto-nexora`. 37 passed, 1 skipped |
| `tests/instalador-codificacion.test.ts` | Entorno: `git ls-files` como `nexuser` sin `safe.directory` | Se configuró `safe.directory`; pasa |
| `tests/api.test.ts` (Ronda 9 x2, «producción rechaza secretos») y `auth-lockout`, `gv-adversarial-independiente`, `telegram`, `drive-backup` en la primera pasada de G3 | Entorno: faltaba `apps/api/dist/main.js` y había un `.env` en el worktree | Se compiló la API y se quitó `.env`; pasan, salvo `drive-backup` |
| `tests/api.test.ts` (6 pruebas de Tienda/cuadre/D-04/R9-A05) en G3b | Base reutilizada (la prueba no es repetible, 409 y números de caja ya tomados) | En base nueva: 182/182 passed. No hay defecto |
| `tests/drive-backup.test.ts` (15 pruebas) | Entorno: el servidor embebido es PostgreSQL 18.4 y el único `pg_dump` del equipo es la 16.15; `pg_dump` se niega por diferencia de versión (`PG_DUMP_BIN`) | **No ejecutable aquí.** Debe correr en el runner de la PC o en CI con cliente PostgreSQL 18. No se marca como flaky ni se cambia nada |

Efecto lateral a revisar: durante G1 una prueba de citas de `docs/sistema` reescribió ~17 archivos de `docs/sistema/*` (números de línea de las citas, p. ej. `sales.ts:4405` a `4411`). Se revirtieron sin confirmar. Las citas de integración están desactualizadas respecto del código; `pnpm docs:citas` las reancla en una pasada propia.

## Qué NO se pudo correr aquí (para el CI de la PC)

- Playwright / e2e: `pnpm test:e2e`, `playwright.product.config.ts` y el humo de navegador de `scripts/verify.mjs` y `verify-product.mjs` (no hay navegadores instalados ni espacio).
- `scripts/verify-product.mjs` completo: API en modo producto (`PRODUCT_TENANCY=required`, build web con `VITE_PRODUCT_TENANCY=required`, `deploy/render/producto-predeploy.mjs`) y `vitest.product-integration.config.ts`. En modo tienda se corrió `vitest.integration.config.ts`; las suites GV de tienda se omiten solas en modo producto.
- Windows: job `windows-installer`, `pnpm instalador:validar`, `tests/portabilidad.test.ts` en Windows, los `.ps1` de `instalador/tests`, firma, NSIS (`instalador/build.ps1`).
- Docker: job `render-images` (construcción de imágenes y `post-deploy-check.mjs`).
- `tests/drive-backup.test.ts` (necesita `pg_dump` 18).
- Node 24 (el repo lo pide; aquí 22.23.4). Tauri/Capacitor y `pnpm build` completo (web).
- `pnpm test:integration` ya cubierto como G3; `ia:eval:vivo` y cualquier prueba contra servicios externos reales.
