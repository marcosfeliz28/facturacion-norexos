#!/bin/sh
# Arranque de Dockerfile.unico: migraciones, API interna y Nginx delante.
# Si la API o Nginx terminan, termina el contenedor y el alojamiento lo
# reinicia; nunca queda la web sola respondiendo 502.
set -eu

: "${PORT:=10000}"
case "$PORT" in "" | *[!0-9]*) echo "PORT no contiene un puerto válido." >&2; exit 1 ;; esac
api_port=3001
[ "$PORT" != "$api_port" ] || { echo "PORT no puede ser $api_port (lo usa la API)." >&2; exit 1; }

if printf '%s' "${RENDER_GIT_COMMIT:-}" | grep -Eq '^[a-fA-F0-9]{7,64}$'; then
  printf 'window.__NEXORA_SENTRY_RELEASE__ = "nexora-pos@%s";\n' \
    "$RENDER_GIT_COMMIT" > /usr/share/nginx/html/runtime-config.js
fi
nexora-render-security-headers /etc/nginx/nexora/security-headers.conf.in \
  /etc/nginx/snippets/nexora-security-headers.conf
nexora-render-trusted-edge /etc/nginx/snippets/nexora-trusted-edge.conf \
  /etc/nginx/snippets/nexora-cloudflare-ips.conf
printf 'server 127.0.0.1:%s;\n' "$api_port" > /etc/nginx/snippets/nexora-api-upstream.conf
export PORT
# shellcheck disable=SC2016 # envsubst recibe el nombre literal
envsubst '${PORT}' < /etc/nginx/nexora/default.conf.template > /etc/nginx/conf.d/default.conf
nginx -t -q

as_node() { setpriv --reuid=node --regid=node --init-groups env HOME=/home/node "$@"; }

# El plan gratuito no tiene preDeployCommand: las migraciones corren aquí,
# antes de abrir el puerto. Si fallan, el despliegue falla y no se publica.
# Al despertar no suele haber nada pendiente: basta el chequeo de solo lectura
# (con 0.1 CPU el paso completo añade unos 40 s). Ante la duda, paso completo.
cloud="deploy/render/with-cloud-env.mjs"
if [ -f deploy/render/producto-predeploy.mjs ]; then
  check=$(as_node node "$cloud" node deploy/render/producto-precheck.mjs)
  printf '%s\n' "$check"
  case "$check" in
    *"; pendientes: 0;"*) ;;
    *) as_node node deploy/render/producto-predeploy.mjs ;;
  esac
else # tienda: mismo preDeployCommand de render.yaml
  as_node node "$cloud" node apps/api/node_modules/prisma/build/index.js \
    migrate deploy --schema apps/api/prisma/schema.prisma
fi

as_node PORT="$api_port" node --max-old-space-size=256 \
  deploy/render/with-cloud-env.mjs apps/api/dist/main.js &
api_pid=$!
# Nginx abre el puerto público cuando la API ya escucha (con 0.1 CPU tarda ~40 s).
i=0
until bash -c "</dev/tcp/127.0.0.1/$api_port" 2>/dev/null; do
  i=$((i + 1))
  kill -0 "$api_pid" 2>/dev/null || { echo "La API terminó al arrancar." >&2; exit 1; }
  [ "$i" -lt 300 ] || { echo "La API no quedó lista a tiempo." >&2; exit 1; }
  sleep 1
done
nginx -g 'daemon off;' &
nginx_pid=$!

stopping=0
stop() {
  stopping=1
  kill -QUIT "$nginx_pid" 2>/dev/null || true
  kill -TERM "$api_pid" 2>/dev/null || true
}
trap stop TERM INT
while [ "$stopping" = 0 ] && kill -0 "$api_pid" 2>/dev/null && kill -0 "$nginx_pid" 2>/dev/null; do
  sleep 2 & wait $! || true
done
[ "$stopping" = 1 ] && { wait "$api_pid" || true; exit 0; }
echo "Terminó la API o Nginx; se detiene el contenedor para reiniciarlo." >&2
stop
exit 1
