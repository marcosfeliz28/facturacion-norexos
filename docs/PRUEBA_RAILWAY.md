# Prueba del POS en Railway (copia con datos ficticios)

Ensayo aparte: no toca el POS real ni su base. Una sola imagen
(`deploy/render/Dockerfile.unico`) más un PostgreSQL 17 de Railway.

## Montaje

1. Proyecto nuevo con PostgreSQL **17** y un servicio desde esta rama, con
   `RAILWAY_DOCKERFILE_PATH=deploy/render/Dockerfile.unico`, salud
   `/healthz/deep` y autodespliegue apagado.
2. Variables: `RENDER_DATABASE_URL` (referencia a la base), `JWT_SECRET` (nuevo,
   nunca el del POS real), `WEB_ORIGIN` (dirección pública), `PORT=10000`,
   `ENABLE_SWAGGER=false`.
3. Tope de gasto mensual puesto en Railway antes de encender.

## Qué debe pasar antes de pensar en mudar el POS real

- Venta, cobro mixto, devolución, anulación y cierre de caja con datos ficticios.
- Impresión del recibo y eventos en tiempo real entre dos equipos.
- **IP del cliente:** Nginx solo reconoce la cadena de Render y Cloudflare. Fuera
  de ahí todos los equipos se ven con una misma IP y comparten el límite de
  intentos de entrada: hay que resolverlo.
- Una semana sin caídas, costo real medido y respaldo diario restaurado.

## Mudanza real (otro día, con el «listo» de Marcos y 0 cajas abiertas)

Respaldo en Drive funcionando, cierre de cajas, respaldo final, crear el rol
`nexora_tenant_runtime` en la base nueva (los roles no viajan en el respaldo),
restaurar, comparar ventas, cajas y existencias, y cambiar la dirección. El POS
de Render queda suspendido, sin borrar, como vuelta atrás.

## Prueba local

`docker build -f deploy/render/Dockerfile.unico -t nexora-unico:ci . && bash scripts/unico-smoke.sh`
