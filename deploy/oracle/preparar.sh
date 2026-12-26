#!/bin/bash
# Prepara Norexos en un Ubuntu nuevo. Se puede repetir: no cambia claves ni datos.
# Uso: bash deploy/oracle/preparar.sh https://DIRECCION-PUBLICA
set -euo pipefail
cd "$(dirname "$0")"
url=${1:?Falta la dirección pública, por ejemplo https://demo.nexorapos.net}
case "$url" in https://*[!A-Za-z0-9.:/-]* | https:// | https://*/) echo "Dirección no válida (sin barra final)." >&2; exit 1 ;; https://*) ;; *) echo "Debe empezar por https://" >&2; exit 1 ;; esac
umask 077
mkdir -p secretos respaldos
for s in db_admin db_app; do [ -s "secretos/$s" ] || openssl rand -hex 24 | tr -d '\n' > "secretos/$s"; done
if [ ! -s .env ]; then
  printf 'WEB_ORIGIN=%s\nAPP_PUBLIC_URL=%s\nJWT_SECRET=%s\nDATABASE_URL=postgresql://nexora_saas_migrator:%s@db:5432/nexora_saas?options=-c%%20TimeZone%%3DUTC\n' \
    "$url" "$url" "$(openssl rand -hex 32)" "$(cat secretos/db_app)" > .env
fi
# Los contenedores leen los secretos con su propio usuario; la carpeta sigue cerrada.
chmod 644 secretos/*
[ -n "${NOREXOS_IMAGE:-}" ] || docker compose build app
docker compose up -d --wait --wait-timeout 300 db app respaldo
echo "Norexos está encendido, sin dirección pública todavía."
