#!/bin/bash
# Ensayo completo en una carpeta temporal y con proyecto propio. No usar en el
# servidor real: borra al final los volúmenes del ensayo.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export NOREXOS_IMAGE=${NOREXOS_IMAGE:?imagen ya construida} COMPOSE_PROJECT_NAME="norexos-prueba-$$"
tmp=$(mktemp -d); mkdir -p "$tmp/a/b/oracle"; cp "$here"/* "$tmp/a/b/oracle/"; cd "$tmp/a/b/oracle"
fin() { st=$?; [ $st = 0 ] || docker compose logs --tail 40 >&2 || true; docker compose down -v >/dev/null 2>&1 || true; rm -rf "$tmp" 2>/dev/null || true; exit $st; }
trap fin EXIT
fail() { echo "FALLO oracle: $*" >&2; exit 1; }
pide() { docker compose exec -T app node -e "
fetch('http://app:10000$1',{headers:{'cf-connecting-ip':'203.0.113.9','x-forwarded-for':'203.0.113.9'}}).then(r=>console.log(r.status),()=>console.log(0))"; }
espera() { for _ in $(seq 1 90); do [ "$(pide /healthz/deep 2>/dev/null)" = 204 ] && return; sleep 1; done; fail "no quedó listo"; }

echo "1) Instalación desde cero"
bash preparar.sh https://prueba.example.com; espera
[ "$(pide /)" = 200 ] && [ "$(pide /api/products)" = 400 ] || fail "app o aislamiento"
[ -z "$(docker compose ps --format '{{.Publishers}}' | grep -E '0\.0\.0\.0|127\.0\.0\.1' || true)" ] || fail "hay puertos abiertos"
[ "$(docker compose exec -T db psql -U postgres -Atc "SELECT rolsuper FROM pg_roles WHERE rolname='nexora_saas_migrator'")" = f ] || fail "dueño con superusuario"

echo "2) Repetir no cambia claves ni datos"
docker compose exec -T db psql -q -U postgres -d nexora_saas -c "SET ROLE nexora_saas_migrator" -c "CREATE TABLE ensayo AS SELECT 42 AS n"
antes=$(cat .env secretos/* | sha256sum); bash preparar.sh https://otra.example.com; [ "$antes" = "$(cat .env secretos/* | sha256sum)" ] || fail "cambió claves"

echo "3) Reinicio del servidor"
docker compose restart >/dev/null; espera
[ "$(docker compose exec -T db psql -U postgres -d nexora_saas -Atc 'SELECT n FROM ensayo')" = 42 ] || fail "perdió datos"

echo "4) El respaldo se restaura"
docker compose exec -T db psql -q -U postgres -c "CREATE DATABASE vuelta OWNER nexora_saas_migrator"
for _ in $(seq 1 30); do n=$(docker compose exec -T respaldo sh -c 'ls -1t /respaldos/*.dump 2>/dev/null | head -1'); [ -n "$n" ] && break; sleep 1; done
[ -n "$n" ] || fail "no hay respaldo"
docker compose exec -T respaldo sh -c "PGPASSWORD=\$(cat /run/secrets/db_app) pg_restore --no-owner --exit-on-error -h db -U nexora_saas_migrator -d vuelta $n"
q="SELECT count(*) FROM pg_tables WHERE schemaname='public' "
a=$(docker compose exec -T db psql -U postgres -d nexora_saas -Atc "$q"); b=$(docker compose exec -T db psql -U postgres -d vuelta -Atc "$q")
[ "$a" -gt 50 ] && [ "$a" = "$b" ] || fail "restauración: $a contra $b tablas"
echo "   $a tablas"; docker stats --no-stream --format '   {{.Name}} {{.MemUsage}}' $(docker compose ps -q)
echo "Ensayo para servidor propio: correcto ($(uname -m))."
