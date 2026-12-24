#!/usr/bin/env bash
# Humo de la imagen única (Dockerfile.unico) con PostgreSQL desechable, con los
# límites del plan gratuito: 512 MB y 0.1 CPU. Incluye reinicio tras dormir y
# respaldo + restauración en una base nueva. No toca servicios reales.
set -euo pipefail
IMAGE=${NEXORA_UNICO_IMAGE:-nexora-unico:ci}
CPUS=${NEXORA_SMOKE_CPUS:-1}
PG_IMAGE=${NEXORA_PG_IMAGE:-postgres:17.11@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3}
PORT=${NEXORA_SMOKE_PORT:-18090}
URL="http://127.0.0.1:${PORT}"
s="$$"; net="nexora-unico-$s"; db="nexora-unico-db-$s"; app="nexora-unico-app-$s"
pw=$(openssl rand -hex 16); jwt=$(openssl rand -hex 32)
base="postgresql://nexora_saas_migrator:${pw}@db:5432"

fail() { echo "FALLO único: $*" >&2; exit 1; }
cleanup() {
  st=$?
  [ "$st" -eq 0 ] || docker logs --tail 60 "$app" >&2 2>&1 || true
  docker rm -f "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  exit "$st"
}
trap cleanup EXIT
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$1" || true; }
espera() {
  for i in $(seq 1 "$3"); do
    [ "$(code "$1")" = "$2" ] && { echo "   $1 → $2 en ${i}s"; return 0; }
    sleep 1
  done
  fail "$1 no respondió $2"
}
sql() { docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U postgres "$@"; }
cuentas() {
  sql -d "$1" -Atq <<'SQL'
SELECT format('SELECT %L, count(*) FROM public.%I;', tablename, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY 1 \gexec
SQL
}

docker network create "$net" >/dev/null
docker run -d --name "$db" --network "$net" --network-alias db \
  -e POSTGRES_PASSWORD="$pw" "$PG_IMAGE" -c ssl=on \
  -c ssl_cert_file=/etc/ssl/certs/ssl-cert-snakeoil.pem \
  -c ssl_key_file=/etc/ssl/private/ssl-cert-snakeoil.key >/dev/null
for _ in $(seq 1 60); do docker exec "$db" pg_isready -q -U postgres -h 127.0.0.1 && break; sleep 1; done
sql -q -v pw="$pw" <<'SQL'
CREATE ROLE nexora_saas_migrator LOGIN CREATEROLE PASSWORD :'pw';
CREATE DATABASE nexora_saas OWNER nexora_saas_migrator;
CREATE DATABASE restaurada OWNER nexora_saas_migrator;
SQL

echo "1) Base nueva: migra, arranca y atiende por un solo puerto"
docker run -d --name "$app" --network "$net" -p "127.0.0.1:${PORT}:10000" \
  --memory 512m --memory-swap 512m --cpus "$CPUS" \
  -e PORT=10000 -e ENABLE_SWAGGER=false -e PRODUCT_TENANCY=required \
  -e RENDER_DATABASE_URL="$base/nexora_saas" -e WEB_ORIGIN="$URL" \
  -e JWT_SECRET="$jwt" "$IMAGE" >/dev/null
espera "$URL/healthz/deep" 204 300
[ "$(code "$URL/")" = 200 ] || fail "no sirve la app"
[ "$(code "$URL/api/health")" = 200 ] || fail "no sirve la API"
[ "$(code "$URL/api/products")" = 400 ] || fail "aislamiento por empresa ausente"
[ "$(code "$URL/no-existe")" = 404 ] || fail "ruta inexistente"
curl -sI "$URL/" | grep -qi '^content-security-policy:' || fail "faltan cabeceras de seguridad"
docker exec "$app" sh -c 'ps -eo user,args 2>/dev/null || for p in /proc/[0-9]*; do echo "$(stat -c %U $p) $(tr "\0" " " <$p/cmdline)"; done' \
  | grep 'dist/main.js' | grep -v grep | grep -q '^node' || fail "la API corre como root"
echo "   memoria: $(docker stats --no-stream --format '{{.MemUsage}}' "$app")"

echo "2) Dormir y despertar"
docker stop -t 30 "$app" >/dev/null
[ "$(docker inspect -f '{{.State.ExitCode}}' "$app")" = 0 ] || fail "no se detuvo limpio"
docker start "$app" >/dev/null
espera "$URL/healthz/deep" 204 200

echo "3) Si la API cae, termina el contenedor"
docker exec "$app" node -e "
const fs=require('fs');for(const p of fs.readdirSync('/proc').filter(n=>/^\d+$/.test(n)))try{const c=fs.readFileSync('/proc/'+p+'/cmdline','utf8');if(+p!==process.pid&&c.startsWith('node')&&c.includes('dist/main.js'))process.kill(+p,'SIGKILL')}catch{}"
for _ in $(seq 1 20); do [ "$(docker inspect -f '{{.State.Running}}' "$app")" = false ] && break; sleep 1; done
[ "$(docker inspect -f '{{.State.Running}}' "$app")" = false ] || fail "siguió vivo sin API"

echo "4) Respaldo y restauración en base nueva"
docker run --rm --network "$net" -e DUMP="$base/nexora_saas" -e REST="$base/restaurada" "$IMAGE" sh -c '
  set -e; B=/usr/lib/postgresql/17/bin
  $B/pg_dump -Fc --no-owner "$DUMP" -f /tmp/r.dump
  $B/pg_restore --no-owner --exit-on-error -d "$REST" /tmp/r.dump'
a=$(cuentas nexora_saas); b=$(cuentas restaurada)
[ -n "$a" ] && [ "$a" = "$b" ] || fail "la restauración no cuadra"
echo "   $(printf '%s\n' "$a" | wc -l) tablas iguales"
echo "Prueba de humo de la imagen única: correcta."
