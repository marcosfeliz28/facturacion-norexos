#!/usr/bin/env bash
# Ejecuta todas las pruebas de QA de errores. Requiere los servidores de README.md levantados
# (4174 build por defecto, 4175 build con API falsa, 4176 build con contacto Norexos, 4180 fake-api).
set -u
cd "$(dirname "$0")"
: > resultados.jsonl
for s in 01-flujos 02-hostiles 03-red 04-carga 05-teclado-a11y 06-consola-barrido 07-norexos 08-extra 10-busqueda-acentos 09-evidencias 11-verificacion-fixes; do
  echo "=== $s ==="
  node "$s.mjs" > "salida-$s.txt" 2>&1 || echo "(termina con código distinto de 0)"
  grep -a -c '^OK' "salida-$s.txt" | sed 's/^/OK: /'
  grep -a -c '^FALLA' "salida-$s.txt" | sed 's/^/FALLA: /'
done
node resumen.mjs
