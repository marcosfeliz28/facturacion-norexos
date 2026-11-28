# Integración de producto, 28-nov-2026

Rama candidata: `claude/producto-integracion`, base `origin/claude/producto-runner-propio` (da200e1b).
Objetivo: correr el CI completo una sola vez en la PC de Marcos cuando vuelva su runner Linux.

## Orden de mezcla (merge commits, sin rebase)
1. `claude/instalador-cierre` (instalador, create-admin, aviso de licencia). Auto-merge limpio.
2. `claude/panel-operador` (panel /plataforma). Auto-merge limpio.
3. `claude/producto-n12-fix` (incluye `producto-qa-regresion`; ofertas por lote). Auto-merge limpio (vitest.config.ts).
4. `claude/producto-licencias-5` (guardia de la clave de pruebas). Auto-merge limpio.

## Conflictos y resolución
Ninguno: los cuatro merges fueron automáticos, sin archivos en conflicto. No se tocó lógica de ventas, caja ni descuentos. Ninguna prueba ni regla de dinero se modificó.
Fusiones automáticas relevantes: `.github/workflows/ci.yml` (instalador-cierre: retention-days 2 y rama producto-nexora en el paso NSIS) y `vitest.config.ts` (n12-fix: tres entradas nuevas, más las listas del resto).

## Fuera de esta rama
- `claude/producto-licencias-1`: en construcción; se mezcla cuando esté terminada.
- Nada se mezcló en `producto-nexora`; no hay PR ni despliegue.

## Validaciones sin instalar
- `node --check` de los .mjs tocados: OK (6).
- `yaml.safe_load` de los 3 workflows: OK.
- `git diff --check`: limpio.
- ci.yml conserva `paths-ignore: ["docs/**"]` (push y pull_request) y los 25 `RUNNER_*` de la base.
- vitest.config.ts conserva las listas de la base y suma `clearance-margin-n12-g`, `platform-validacion-web`, `hallazgos-qa-22nov`, `qa-candado-base` (los archivos existen).
- Sin marcadores de conflicto (la única coincidencia es un PNG binario).
- `pnpm-lock.yaml` y `package.json` sin cambios respecto a la base; ninguna rama añade dependencias.

## Lo que el CI de la PC debe confirmar
- Instalar con lockfile congelado y typecheck/lint completos.
- Vitest completo (incluidas las 4 pruebas nuevas listadas) y las pruebas del instalador (`instalador/tests`, `license-key-guard`).
- Pruebas de dinero: clearance/ofertas por lote (n12), cajas, descuentos, sin regresiones.
- E2E Playwright y `verify-product`, incluido el panel /plataforma.
- Build del instalador (NSIS) y `release-license-guard` / guardia de la clave de pruebas.
- `qa-carga-cajas` y `candado-base`.
- Que el CI no se dispare en subidas que solo cambian docs/.
