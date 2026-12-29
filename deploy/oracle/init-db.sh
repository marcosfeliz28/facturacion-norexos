#!/bin/bash
# Solo corre con la base vacía. Dueño sin superusuario, como en Render.
set -euo pipefail
psql -X -q -v ON_ERROR_STOP=1 -U postgres -v pw="$(cat /run/secrets/db_app)" <<'SQL'
CREATE ROLE nexora_saas_migrator LOGIN CREATEROLE PASSWORD :'pw';
CREATE DATABASE nexora_saas OWNER nexora_saas_migrator;
SQL
