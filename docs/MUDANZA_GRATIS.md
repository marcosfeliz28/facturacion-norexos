# Norexos en alojamiento gratuito (demostración)

Una sola imagen (`deploy/render/Dockerfile.unico`) con web y API: servicio web
gratuito de Render más PostgreSQL gratuito de Neon. Solo para demostración: con
el primer cliente que pague se vuelve al plan de pago (`render.producto.yaml`).

## Límites

- Se duerme a los 15 min sin visitas; despertar tarda cerca de 1 min con 0.1 CPU.
- Dormido no corren avisos, resumen diario ni respaldo automático.
- Neon gratis: 1 GB, 100 h de cómputo al mes por proyecto e historial de 6 h. Si
  el tráfico no deja dormir el servicio, las horas pueden agotarse antes de fin
  de mes: vigilarlo la primera semana.

## Neon

1. Proyecto con PostgreSQL 17, región AWS US East (N. Virginia).
2. Rol **`nexora_saas_migrator`** (nombre exacto; `scripts/producto-bootstrap.sql`
   lo exige) y base `nexora_saas` con ese rol como dueño.
3. Copiar la conexión **directa** (sin «pooled», el host no lleva `-pooler`): la
   API usa `options`, LISTEN y `SET LOCAL ROLE`.

## Render (servicio web, plan Free, Virginia)

Dockerfile `./deploy/render/Dockerfile.unico`, salud `/healthz/deep`, sin
autodespliegue. Variables: `RENDER_DATABASE_URL` (la de Neon, la pega el dueño en
el panel), `JWT_SECRET` (nuevo, generado en el panel), `WEB_ORIGIN` y
`APP_PUBLIC_URL` (la dirección del servicio), `PRODUCT_TENANCY=required`,
`VITE_PRODUCT_TENANCY=required`, `PRODUCT_PUBLIC_REGISTRATION=disabled`,
`ENABLE_SWAGGER=false`, `PORT=10000`, y las `PLATFORM_*` y `SUPPORT_*` del
servicio actual. Sin `ANTHROPIC_API_KEY` la IA queda apagada.

## Vuelta atrás

Los servicios de pago se suspenden, no se borran, y antes se exporta su base
desde el panel (Recovery). Volver atrás es reanudarlos.

## Pasar datos (si hiciera falta)

Los roles no viajan en el respaldo: antes de restaurar hay que crear, como dueño
de la base nueva, `nexora_tenant_runtime` y `nexora_platform_billing` (ambos
`NOLOGIN`). Sin ellos `pg_restore` se detiene. Lo ensaya `scripts/unico-smoke.sh`.

## Prueba

`docker build -f deploy/render/Dockerfile.unico -t nexora-unico:ci . && bash scripts/unico-smoke.sh`
