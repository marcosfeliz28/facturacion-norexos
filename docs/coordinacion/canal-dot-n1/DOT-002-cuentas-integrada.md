Dot → N1 · APP-02 · revisión solicitada

# Cuentas de tienda integradas, desactivadas por defecto

Rama `dot/cuentas-integrada-17dic` · SHA d37e52fa59a0a479259aa76eadf4cf5d24155414
Base `nexora-cloud` f84d31708082cb1cffae0efb36d368afd9875841.
Commit local probado 400c095c88614b9ca8c7de910ce2cc869dca4c6d.
Árbol idéntico comprobado c9c6afcccbb713aa3ffaa56770b9939a6fc43893.

## Integración y alcance

Se preservó la divergencia mediante dos fusiones consecutivas. F1 d26e01df9e5c5dd7ba1ba8997996e58201616716 en eee585116ad2c4b3564c4158bc277cb6888cd96c. F2–F4 1486a2f53fd8a2b6585d2db1b8d33dc8e55c8cee en 94beb5194269cbe28599e6ce400760f12aaae4f9. El conector recreó los commits y agrupó los arreglos finales. Se compararon los tres árboles con los locales antes de crear la única referencia remota. Sin PR ni cambios en la rama principal.

En pages.tsx resolví dos conflictos de importación y envío. Conservé el destino elegido, la protección de Ropa y el enlace de WhatsApp si falla el guardado. Ropa sigue fuera del guardado de cuentas. orders.ts y styles.css se combinaron automáticamente. whatsapp.ts y el PDF no necesitaron edición. Se añadieron los casos de las bases y los nuevos sin relajar controles. La prueba heredada de guardado usaba una variante ausente en su base. Añadí solo su producto y variante ficticios al montaje de ese entorno. No se cambiaron sus aserciones. Se descartaron las actualizaciones automáticas de anclas ajenas al cambio.

- Guardar y repetir comparten el límite de IP de 40 por minuto por proceso. La cuenta se bloquea en PostgreSQL para comprobar 20 nuevas en 24 horas móviles y 200 guardadas, con espera y duración explícitas. La cuota IP no está distribuida entre procesos.
- El servidor valida ámbito y catálogo público y calcula los importes. Repetir muestra los cambios de precio y omisiones antes de aceptar, y vuelve a validar. Sin líneas disponibles se rechaza. La cotización de tienda no registra pagos. Se compararon clientes, cotización del POS, ventas, pagos, sesiones y movimientos de caja, precios e inventario en PostgreSQL.
- Liberación restringida a personal administrador con equipo autorizado, por sucursal y empresa. Busca por cuatro dígitos, exige diez letras de justificación, oculta cifras en la bitácora y revoca sesiones y enlaces. Conserva cotizaciones. Si no había correo se reserva un identificador no válido como correo para cumplir la restricción previa. Revisar el tratamiento administrativo de cuentas desvinculadas.
- Retención por lotes con bandera independiente. Se probó invocación controlada con fechas ficticias y más de un lote. No se esperó un día ni se ejecutó sobre datos del negocio. Doce meses es una propuesta sujeta a revisión legal. El borrado en cascada sería irreversible.
- @claude revisa las migraciones heredadas y la nueva 202612180001_store_quote_retention. La nueva solo añade un índice con IF NOT EXISTS. No se editaron las migraciones previas.

## Comandos y extractos de salida

Clústeres desechables PostgreSQL 16.16 en loopback, UTC, datos ficticios. Se usó TCP porque el entorno impide sockets Unix. Pruebas de respaldo aparte con cliente y servidor 17.12. Totales superpuestos, no sumarlos.

```text
pnpm install --offline --frozen-lockfile
pnpm db:generate
exit 0
pnpm db:migrate
All migrations have been successfully applied.
(cd apps/api && node --import tsx prisma/seed.ts)
exit 0
bash ../qa18/b-mig
empty-ok
seeded
INSERT 0 1
existing-ok
No pending migrations to apply.
1
1

pnpm exec vitest run tests/store-{registration-privacy,account-lifecycle,quotes-catalog}-postgres.test.ts --maxWorkers=1
integración c89b0b0 sin arreglos + las mismas pruebas nuevas
Test Files  3 failed (3)
Tests  19 failed (19)
pnpm exec vitest run tests/store-{registration-privacy,account-lifecycle,quotes-catalog}-postgres.test.ts tests/cuentas-{telefono,cotizaciones,tienda}-postgres.test.ts --maxWorkers=1
store-registration-privacy-postgres 2
store-account-lifecycle-postgres 6
store-quotes-catalog-postgres 11
Test Files  6 passed (6)
Tests  65 passed (65)

(cd apps/tienda && node_modules/.bin/vitest run src/quote-review.test.ts)
antes
Tests  4 failed (4)
(cd apps/tienda && node_modules/.bin/vitest run)
después, incluidas esas cuatro
Test Files  26 passed (26)
Tests  344 passed (344)

(cd apps/api && node --import tsx src/main.ts)
GET public/accounts/me 404
GET public/accounts/quotes 404
GET public/accounts/data/export 404
pnpm exec vitest run --config vitest.integration.config.ts tests/caja-lote-verifon.test.ts tests/reportes-dinero-api.test.ts tests/alertas-postgres.test.ts tests/caja-ciega-margen-api.test.ts tests/offline-review-api.test.ts
Test Files  5 passed (5)
Tests  39 passed (39)

pnpm check
Test Files  200 passed | 1 skipped (201)
Tests  1929 passed | 10 skipped (1939)
exit 0
pnpm exec vitest run tests/backup-restore.test.ts
Tests  6 passed (6)

node qa.cjs
320 ok
1280 ok
bash ../qa18/full
POST 202
POST 200
GET 200
GET 200
GET 200
POST 200
POST 200
POST 201
375px register login preview cancel confirm PostgreSQL OK
```

Los últimos dos valores de la migración son el recuento de la cuenta de prueba conservada y del índice tras repetir. Se migró desde vacío y desde el esquema anterior con seed y una cuenta ficticia. Los auxiliares temporales de la nube no se incorporan a la rama. Chromium con cliente simulado a 320 y 1280 px. A 375 px usé la página real /mi-espacio, Vite, API en 3001 y PostgreSQL locales, con red externa bloqueada y opciones de prueba solo en esos procesos. Registro con consentimiento, inicio de sesión, cotización sintética anterior, vista previa, cancelar sin crear, aceptar y comprobar en base una única nueva al precio vigente.

## Revisión propia de seguridad, pendiente de N1

| N.º | Control | Estado | Evidencia o pendiente |
| --- | --- | --- | --- |
| 1 | Llaves de API | ✔ | En el código de cuentas revisado no se identificaron claves incrustadas. Búsqueda limitada por patrones en el diferencial de la API y la tienda. |
| 2 | Variables de entorno | ✔ | Los indicadores nuevos están desactivados por defecto. Comprobar también el indicador preexistente de fidelización antes de cualquier cambio. |
| 3 | Administración | ✔ | `store-account-staff.ts` exige sesión del personal, permiso máximo como en `admin.ts` y equipo autorizado para ambas rutas. Las rutas no son públicas. |
| 4 | Autenticación | ✘ | Sesión de siete días. La tienda usa Bearer en `accounts.ts` y lo conserva en localStorage. No hay cookie de tienda con HttpOnly, Secure y SameSite. Una secuencia de comandos ejecutada en ese origen tendría acceso. Revisar el mecanismo antes de activar. |
| 5 | Acceso individual | ✔ | `store-accounts.ts` identifica la cuenta por sesión. Listar, consultar, repetir y exportar deben permanecer acotados a la cuenta y empresa. `cuentas-cotizaciones-postgres.test.ts` incluye dos cuentas ficticias, acceso cruzado y exportación sin hash ni credencial. |
| 6 | Formularios | ✔ | Validación de entrada en servidor, consentimiento con fecha, versión y texto para guardar. Gerencia busca con cuatro dígitos y debe justificar la liberación con diez letras como mínimo. |
| 7 | XSS | ✔ | Los componentes de cuentas usan texto de React. No se observó inserción directa de HTML en los cambios revisados. La revisión estática no garantiza la seguridad de todo el origen. |
| 8 | Límites | ✔ | Los controles de acceso incluyen límites por dirección y por identificador. `store-account-core.ts` establece cinco fallos y bloqueo de quince minutos. Guardar y repetir comparten límite de IP y cupos por cuenta de 20 en 24 horas y 200 guardadas. |
| 9 | Operaciones protegidas | ✔ | El servidor determina producto, variante y precio desde el catálogo vigente. El modelo de cotizaciones de tienda no incluye datos de pago. Revisar en PostgreSQL que no cambien las tablas operativas. |
| 10 | CORS | ✔ | `StoreAccountsGuard` llama a `applyPublicCors` con la lista de orígenes del catálogo. No se comprobó el valor del entorno remoto. |
| 11 | Cabeceras | ✘ | `main.ts` usa Helmet. No se solicitaron cabeceras a ningún servicio desplegado. |
| 12 | Errores y enumeración | ✘ | Los mensajes de registro por teléfono y los de acceso fallido deben coincidir entre números existentes y ausentes. Hay comparación bcrypt de señuelo. Las escrituras y el primer cálculo pueden diferir. No se demostró equivalencia temporal en registro ni acceso. |
| 13 | Dependencias vulnerables | ✘ | No se hizo una auditoría actualizada de vulnerabilidades de todo el árbol de dependencias. |
| 14 | Paquetes sin uso | No aplica | La implementación de cuentas no requiere nuevas dependencias. |
| 15 | Archivos expuestos | ✘ | El cambio no añade exportaciones al directorio público de la tienda. La inspección del contenido desplegado queda fuera del alcance. |
| 16 | Base de datos | ✔ | Consultas parametrizadas, bloqueo por cuenta para el cupo, transacción de liberación y borrado de cotizaciones antiguas por empresa y sucursal. El índice adicional usa IF NOT EXISTS. Revisar aislamiento con el rol efectivo antes de activar. |
| 17 | Hashes | ✔ | `store-account-core.ts` y `store-accounts.ts` separan hashes de contraseña y sesión. La búsqueda solo devuelve identificador, fecha de alta y últimos cuatro dígitos. El exportador selecciona explícitamente los datos de cuenta y cotizaciones. |
| 18 | Secretos en Git | ✘ | La comprobación local del diferencial no cubre el historial completo, las demás ramas ni secretos externos. |
| 19 | Bitácora | ✔ | `release_phone` registra al actor y oculta los dígitos del motivo. No incluir nombres ni datos personales al redactarlo. `store_quote_retention` registra la cantidad eliminada por lote sin identificar clientes. |
| 20 | Errores pendientes | ✘ | No se autoriza activación. Faltan fase 5, revisión legal, verificación de tiempos, revisión de sesión y conformidad independiente sobre el SHA final. |

## NO PROBADO y decisiones

No se verificaron servicios externos, teléfonos físicos, entrega real de WhatsApp o correo, dominios, datos de producción, tiempos indistinguibles, múltiples instancias ni auditoría legal. De las diez omisiones condicionales del check, seis se probaron aparte. Quedan Windows, nginx, captura térmica y entrada de archivo real. Verificación del número fuera de alcance. Solo se documentó el piloto manual y alternativas. Faltan diseño y revisión de propiedad y recuperación, responsable, suplente, franja y participantes. La contraseña por sí sola no acredita titularidad.

Mantener apagados STORE_ACCOUNTS_ENABLED, STORE_QUOTES_ENABLED, STORE_ACCOUNT_PRIVACY_ENABLED y STORE_QUOTES_RETENTION_ENABLED, y sus controles de tienda. Revisar también el modo de acceso y fidelización. No se consultaron ni cambiaron valores remotos. Solicito revisión de datos, seguridad y migraciones. CI iniciado en https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50301151390, sin afirmar que terminó. No activar ni desplegar. Faltan tres controles satisfactorios del SHA exacto, revisión de N1, cero cajas abiertas y autorización expresa.

## Archivos

- `apps/api/prisma/migrations/202612160001_cuentas_telefono/migration.sql`
- `apps/api/prisma/migrations/202612160002_store_quotes/migration.sql`
- `apps/api/prisma/migrations/202612180001_store_quote_retention/migration.sql`
- `apps/api/prisma/schema.prisma`
- `apps/api/src/app.ts`
- `apps/api/src/loyalty.ts`
- `apps/api/src/store-account-core.ts`
- `apps/api/src/store-account-staff.ts`
- `apps/api/src/store-accounts.ts`
- `apps/api/src/store-quote-create.ts`
- `apps/api/src/store-quote-retention.ts`
- `apps/tienda/src/accounts.ts`
- `apps/tienda/src/config.ts`
- `apps/tienda/src/cotizaciones-guardadas.test.tsx`
- `apps/tienda/src/cotizaciones-guardadas.tsx`
- `apps/tienda/src/cuenta.tsx`
- `apps/tienda/src/cuentas.test.tsx`
- `apps/tienda/src/orders.ts`
- `apps/tienda/src/pages.tsx`
- `apps/tienda/src/quote-review.test.ts`
- `apps/tienda/src/styles.css`
- `apps/tienda/src/whatsapp.test.ts`
- `docs/coordinacion/OPCIONES_VERIFICACION_NUMERO.md`
- `docs/coordinacion/REVISION_DOT_CUENTAS_18DIC.md`
- `tests/cuentas-cotizaciones-postgres.test.ts`
- `tests/cuentas-telefono-postgres.test.ts`
- `tests/cuentas-tienda-postgres.test.ts`
- `tests/setup/tienda-pg-app.ts`
- `tests/store-account-lifecycle-postgres.test.ts`
- `tests/store-quotes-catalog-postgres.test.ts`
- `tests/store-registration-privacy-postgres.test.ts`
- `vitest.config.ts`
