# Instalador de Nexora POS para Windows

Esta carpeta construye un instalador clásico NSIS de 64 bits. Se eligió NSIS en
lugar de Tauri porque el producto que se instala es un servidor local completo:
PostgreSQL, API, PWA HTTPS, servicios, firewall, certificados y tareas de
respaldo. Tauri no sustituye esas tareas de aprovisionamiento.

**Importante:** este instalador configura una base local para un servidor único;
no lo instales en cada laptop si todas las cajas deben compartir la base cloud de
Render. Para el uso cloud compartido, cada equipo debe abrir la PWA publicada y
añadirla como aplicación desde su navegador. La versión nativa de escritorio
conectada a la cloud no está empaquetada aquí.

## Construir en Windows 11

Abre PowerShell en la raíz del repositorio y ejecuta:

```powershell
corepack enable
pnpm instalador:compilar
```

El script verifica Node 24 y pnpm, instala las dependencias bloqueadas, compila
la API y la PWA, descarga Node, PostgreSQL, WinSW y Microsoft Visual C++ Runtime
comprobando SHA-256 y, donde corresponde, la firma Authenticode. Incluye los
binarios oficiales completos de PostgreSQL 18 para Windows e instala NSIS con
`winget` si hace falta. El resultado queda en
`instalador/dist/Nexora-POS-Setup-<versión>.exe`. El nombre y la identidad
visibles son Nexora POS / Grupo Macgen. La ruta interna heredada `FitStore POS`
se conserva para que las instalaciones existentes puedan actualizarse sin mover
ni perder datos.

Para preparar el contenido sin invocar NSIS:

```powershell
pnpm instalador:preparar
```

Para ejecutar las validaciones que no necesitan Windows:

```text
pnpm instalador:validar
```

La validación comprueba también la sintaxis de todos los scripts PowerShell y el
orden de las barreras de mantenimiento: cerrar ventas antes del respaldo,
staging con manifiesto antes de actualizar, rollback desde `.onInstFailed` y
restauración validada con transacción única. También exige exclusión de una sola
instancia y servicios sin autoarranque hasta que la versión nueva responda en
API y HTTPS.

Los artefactos de `instalador/build/` y `instalador/dist/` son generados. No
contienen datos de la tienda ni contraseñas predeterminadas.

## Compilado en CI y firma de código

El job `windows-installer` de `.github/workflows/ci.yml` compila el instalador
en el runner Windows con `instalador/build.ps1 -SinInstalarNSIS` (instala NSIS
con Chocolatey si falta) y lo sube como artefacto de GitHub Actions:
`Nexora-POS-Setup-<versión>` con el `.exe` y `<nombre>.exe.sha256.txt`.

- Solo en empujes a `nexora-cloud`, `claude-pc/*` y `chatgpt-*/*` (no en pull
  requests).
- Se conserva 7 días. Se descarga en la pestaña **Actions** › la ejecución ›
  **Artifacts**.
- Sin secretos de firma, **el `.exe` no está firmado:** Windows SmartScreen avisará
  «editor desconocido». Antes de instalarlo, compara el SHA-256 del `.txt`
  con `Get-FileHash .\Nexora-POS-Setup-<versión>.exe`.

### Firma de código

La firma es opcional en el CI: sin secretos el `.exe` sale sin firmar y el CI
no falla. La regla de la dueña es que la primera venta salga firmada; el plan,
costos y pasos están en [docs/producto/FIRMA_INSTALADOR.md](../docs/producto/FIRMA_INSTALADOR.md).

- El paso «Firmar el instalador» usa los secretos `ESIGNER_USERNAME`,
  `ESIGNER_PASSWORD`, `ESIGNER_CREDENTIAL_ID` y `ESIGNER_TOTP_SECRET`, y la
  variable `CODESIGNTOOL_DIR` (carpeta con CodeSignTool de SSL.com). Con
  secretos y sin herramienta o sin firma válida, el paso falla a propósito.
- No se usa un `.pfx` en el repositorio: desde junio de 2023 las claves de
  certificados OV y EV viven en un HSM o token, por lo que deben firmar en la
  nube (eSigner) y no exportarse.
- El SHA-256 se calcula después de firmar; compáralo con el `.txt` antes de
  instalar.
