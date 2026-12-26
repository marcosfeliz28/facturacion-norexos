#!/bin/bash
# Copia diaria en el propio servidor; conserva 14. NO protege si Oracle quita el
# servidor: para eso está el respaldo cifrado a Google Drive (docs/RESPALDO_DRIVE.md).
set -uo pipefail
umask 077
while true; do
  f="/respaldos/norexos-$(date -u +%Y%m%d-%H%M%S).dump"
  if PGPASSWORD=$(cat /run/secrets/db_app) pg_dump -Fc --no-owner -h db -U nexora_saas_migrator \
    -f "$f.tmp" nexora_saas && pg_restore -l "$f.tmp" >/dev/null; then
    mv "$f.tmp" "$f"
    echo "Respaldo correcto: $f"
    ls -1t /respaldos/norexos-*.dump | tail -n +15 | xargs -r rm -f
    sleep "$RESPALDO_CADA"
  else
    rm -f "$f.tmp"
    echo "FALLÓ el respaldo; se reintenta en 10 min." >&2
    sleep 600
  fi
done
