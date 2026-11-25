# Prueba automática del instalador en Windows limpio (25-nov-2026)

Corrida 45570939363 (`windows-latest`, rama `claude/instalador-fix`, SHA 97d2b076): compila el instalador, instala en silencio (código 0), levanta los 3 servicios (FitStorePostgreSQL, FitStoreAPI, FitStoreWeb), salud OK, una venta en efectivo con cierre de caja, respaldo `.dump` y desinstalación conservando datos: todo OK.

Sin probar todavía: desinstalar borrando datos (`-PurgeData`), actualizar y revertir versión, Windows 10 y 11 reales, impresora térmica y lector de código de barras.

## Antes de vender el instalado

Lo que falta (a 25-nov-2026):

- [ ] `.exe` publicado por el CI: la facturación de GitHub Actions de la cuenta está frenada y los jobs mueren en segundos; sin ella no sale el instalador.
- [ ] Firma del instalador: certificado de firma de código y los secretos `ESIGNER_*` en el repositorio; sin firma Windows muestra «editor desconocido».
- [ ] Prueba en Windows 10 y 11 reales (no solo `windows-latest`), incluida la desinstalación con `-PurgeData` y actualizar/revertir versión.
- [ ] Impresora térmica y lector de código de barras probados en una caja real.
- [ ] Precio confirmado por Marcos (ver `PRECIOS_INSTALADO.md`).
- [ ] Términos de uso y política de privacidad revisados por un abogado.
