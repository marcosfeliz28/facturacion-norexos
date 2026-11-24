# Checklist de prueba del instalador en Windows 10 y 11 limpios

**Para:** la dueña (o quien pruebe en su nombre).
**Versión:** la del `.exe` que sale del job `windows-installer` (ver
`instalador/VERSION`). Guarda el SHA-256 del `.exe` y compáralo con el `.txt`.
**Qué no hacer:** no pruebes en la PC donde ya hay ventas reales; usa una máquina
limpia o una máquina de prueba. Anota cada paso con fecha, hora y resultado.

## Estado de lo que ya cubre el CI (24-nov-2026)

Último run de `nexora-cloud` (`4887509`, «FitStore checks», verde):

- `windows-installer` pasa: instala dependencias, `portabilidad.test.ts` y
  `pnpm instalador:validar` en Windows, y compila el `.exe`.
- `verify` pasa: `pnpm check`, respaldo y restauración con PostgreSQL 17 en Linux.
- `render-images` pasa: construye imágenes de la API y la web.

**Lo que el CI no prueba de verdad:** que el `.exe` se instale en una Windows
limpia, que arranque los tres servicios, que se venda con lector o impresora, que
un respaldo caiga en la carpeta correcta y que una desinstalación o reinstalación
conserve datos. Todo eso requiere la PC. Las pruebas `Windows-Smoke*.ps1` se
ejecutan en el CI sólo sobre la base de prueba, no sobre una instalación real.

## Antes de empezar (una vez)

1. Descarga el `.exe` del artefacto `Nexora-POS-Setup-<versión>` (pestaña Actions
   › la última ejecución de `nexora-cloud` › Artifacts). Descarga también el `.txt`.
2. En PowerShell, en la carpeta de descarga:
   `Get-FileHash .\Nexora-POS-Setup-<versión>.exe -Algorithm SHA256` y compáralo
   con el `.txt`. Si no coincide, **no instales**.
3. Máquina: Windows 11 Pro/Home limpia (y luego Windows 10 22H2). Sin Visual C++
   previo si es posible. Espacio libre mínimo 10 GB.
4. Red: Wi-Fi de la tienda. Dejar listo un lector de código de barras USB, una
   impresora térmica y, si se quiere probar pagos, un teléfono Android y un iPhone.
5. Tener a mano la contraseña de 12+ caracteres y el PIN de 6 dígitos que vas a elegir.

## A. Instalación

| #   | Paso                                         | Resultado esperado                                                                                          | OK / Falla / Nota |
| --- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------- |
| A1  | Clic derecho › Ejecutar como administrador   | Pide permiso de administrador; si SmartScreen avisa «editor desconocido», sólo sigue si el SHA-256 coincide |                   |
| A2  | Escribe nombre y correo del dueño            | Acepta; sin errores                                                                                         |                   |
| A3  | Contraseña (12+) repetida y PIN de 6 dígitos | Rechaza una contraseña corta y un PIN de 5 o 7 dígitos; acepta los válidos                                  |                   |
| A4  | Pantalla de respaldos                        | Dice que el respaldo diario va a `%ProgramData%\FitStore POS\Backups`                                       |                   |
| A5  | Pulsa Instalar y espera                      | Termina sin errores; el primer arranque puede tardar varios minutos                                         |                   |
| A6  | Reinicia la PC dos veces                     | Tras cada reinicio, el acceso «Nexora POS» sigue y los tres servicios arrancan solos                        |                   |

Comprobación técnica después de A6 (PowerShell como administrador):

```powershell
Get-Service FitStorePostgreSQL, FitStoreAPI, FitStoreWeb | Format-Table Name, Status, StartType
Test-NetConnection 127.0.0.1 -Port 4173   # debe responder
```

## B. Primera apertura y activación

| #   | Paso                                                                | Resultado esperado                                                                                                                         | OK / Falla / Nota |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| B1  | Abre «Nexora POS» del escritorio                                    | Abre en el navegador por HTTPS; acepta el certificado local                                                                                |                   |
| B2  | Confirma el certificado en Android y en iPhone (sección del manual) | Ambos abren la PWA sin error de seguridad tras instalar el certificado                                                                     |                   |
| B3  | Inicia sesión con el correo y la contraseña del dueño               | Entra; el PIN pide el segundo factor donde corresponda                                                                                     |                   |
| B4  | Completa Configuración: nombre del negocio, RNC y datos reales      | Se guardan y aparecen en el recibo de prueba                                                                                               |                   |
| B5  | Activa la licencia (si aplica en la versión)                        | La pantalla de licencia acepta la clave; el límite de instalación se respeta (prueba con una segunda instalación sólo si la dueña lo pide) |                   |

## C. Venta y recibo

| #   | Paso                                              | Resultado esperado                                                     | OK / Falla / Nota |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------- | ----------------- |
| C1  | Crea un producto de prueba con precio y costo     | Guarda; el precio no cambia por ofertas                                |                   |
| C2  | Vende un producto con efectivo                    | Total correcto con 2 decimales; cambio correcto                        |                   |
| C3  | Vende con tarjeta (lector) y con transferencia    | Pide referencia; caja cuadra al cerrar                                 |                   |
| C4  | Imprime el recibo en la térmica                   | Sale con nombre, RNC, ITBIS y total; la impresora se ve en Windows     |                   |
| C5  | Desconecta internet (deja la Wi-Fi local) y vende | La venta se completa en la red local; al volver internet se sincroniza |                   |
| C6  | Cierra caja                                       | Pide conteo; muestra diferencia si la hay                              |                   |

## D. Respaldo

| #   | Paso                                                                                                                                             | Resultado esperado                                                                     | OK / Falla / Nota |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------- |
| D1  | Busca la tarea «FitStore POS - Respaldo diario» en el Programador de tareas                                                                      | Existe, a las 2:00 a. m. y con «ejecutar al encender si se perdió»                     |                   |
| D2  | Ejecuta la tarea a mano                                                                                                                          | Aparece `FitStore_*.dump`, `.sha256` y `.json` en `%ProgramData%\FitStore POS\Backups` |                   |
| D3  | Revisa la ACL de la carpeta de respaldos                                                                                                         | Sin permisos para Usuarios ni Todos; sólo SYSTEM, Administradores y la cuenta lectora  |                   |
| D4  | Copia el respaldo a una USB y restáuralo en una base de prueba (`Restore-FitStore.ps1` o el procedimiento de la sección «Restaurar un respaldo») | La venta de prueba aparece en la copia restaurada                                      |                   |

## E. Apagón a mitad de venta

Hazlo con una venta de prueba y con la caja abierta.

| #   | Paso                                                                                                            | Resultado esperado                                                                   | OK / Falla / Nota |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------- |
| E1  | Deja una venta a medio cobrar (antes de confirmar) y corta la energía (desenchufa el equipo; usa un UPS si hay) | Al encender, los servicios arrancan y la venta no confirmada no aparece como cobrada |                   |
| E2  | Confirma otra venta y corta la energía justo después de imprimir                                                | Al encender, la venta confirmada está en el sistema y no se duplica al reintentar    |                   |
| E3  | Revisa `%ProgramData%\FitStore POS\logs` (o la ruta de registros)                                               | No hay errores de base de datos sin recuperar                                        |                   |

## F. Actualización

Requiere una versión anterior instalada (la que está en la tienda hoy) con ventas
de prueba.

| #   | Paso                                                                                                | Resultado esperado                                                                                                                                         | OK / Falla / Nota |
| --- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| F1  | Anota ventas y saldo de caja antes de actualizar                                                    | Cifras guardadas                                                                                                                                           |                   |
| F2  | Ejecuta el instalador nuevo encima                                                                  | Pasa el preflight, hace respaldo antes de tocar la base, muestra progreso                                                                                  |                   |
| F3  | Termina la actualización                                                                            | Ventas, productos y caja iguales a F1; las migraciones se aplican                                                                                          |                   |
| F4  | Simula falla: corta la energía a mitad de la actualización (prueba aparte, con copia de la máquina) | Al volver, la recuperación indicada en `docs/INSTALADOR.md` deja el sistema vendiendo o con respaldo verificado; nunca queda sin servicios sin explicación |                   |

## G. Desinstalar y reinstalar conservando datos

| #   | Paso                                                                                | Resultado esperado                                                                                                                           | OK / Falla / Nota |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| G1  | Configuración › Aplicaciones › Nexora POS › Desinstalar, opción **conservar datos** | Quita servicios, tareas, firewall y accesos; no borra `%ProgramData%\FitStore POS`                                                           |                   |
| G2  | Revisa que los tres servicios ya no existen y que la carpeta de datos sigue         | `Get-Service FitStore*` vacío; datos presentes                                                                                               |                   |
| G3  | Reinstala con el mismo instalador                                                   | Reaparecen ventas, productos y el usuario dueño; no pide crear la base de nuevo                                                              |                   |
| G4  | Prueba aparte el borrado explícito (sólo en máquina sin datos importantes)          | Pide doble confirmación; copia conservada queda en `%ProgramData%\Nexora POS - respaldos conservados\…` y la ruta exacta aparece en pantalla |                   |

## H. Señales de alarma (detén la prueba y avisa)

- El SHA-256 no coincide con el `.txt`.
- Un servicio queda en «Detenido» tras reiniciar, o dos reinicios seguidos
  dejan la web sin responder en `https://localhost:4173`.
- Una venta confirmada desaparece o aparece dos veces.
- Un respaldo con cero bytes o sin `.sha256`.
- La carpeta de respaldos es legible por Usuarios o Todos.

## Lo que falta para probar en Windows 10 y 11 limpios (prioridad)

1. **Hoy:** que la dueña o alguien con una PC Windows 11 limpia haga las secciones
   A, B y C. Sin esto no hay nada más que decidir.
2. **Antes de vender:** secciones D y E en la misma máquina. Son las que más
   daño pueden hacer (respaldos y ventas).
3. **Antes de la primera actualización a un cliente:** sección F, con una copia de
   una tienda real (nunca la base viva).
4. **Windows 10 22H2:** repetir A y G en una máquina aparte; PostgreSQL y WinSW
   no fueron probados allí en este entorno.
5. **Firma:** cuando exista el certificado (ver `docs/producto/FIRMA_INSTALADOR.md`),
   repetir A1 con el `.exe` firmado y comprobar que el aviso de SmartScreen no
   aparece o es de reputación, no de firma.
6. **Antes de cualquier venta de instalado:** la sección 4 de
   `docs/INSTALADOR.md` ya lista pruebas con lector, cuatro cajas y Android/iPhone.
   Eso sigue pendiente.
7. **Código pendiente antes de la prueba real:** `CodeSignTool` y el paso de firma
   del CI aún no se probaron con un certificado real; revisar `ESIGNER_*` antes de
   activarlos.
