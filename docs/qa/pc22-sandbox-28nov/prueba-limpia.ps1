# Corre DENTRO de Windows Sandbox (usuario admin). C:\prueba = carpeta del host (instalador + salida).
$ErrorActionPreference = 'Continue'
$dir = 'C:\prueba'; $out = Join-Path $dir 'salida'; New-Item -ItemType Directory -Force $out | Out-Null
$log = Join-Path $out 'pasos.log'
function Paso($t) { Add-Content $log ("{0:HH:mm:ss} {1}" -f (Get-Date), $t) }
$r = [ordered]@{ inicio = (Get-Date).ToString('o'); windows = (Get-CimInstance Win32_OperatingSystem).Caption }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Captura($nombre) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save((Join-Path $out "$nombre.png")); $bmp.Dispose()
}
# PowerShell 5.1: aceptar el certificado autofirmado de la instalación local.
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
[System.Net.ServicePointManager]::SecurityProtocol = 'Tls12'
function Http($url) {
  try { $x = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 20; @{ status = [int]$x.StatusCode; body = $x.Content.Substring(0, [math]::Min(300, $x.Content.Length)) } }
  catch { @{ status = [int]$_.Exception.Response.StatusCode; error = $_.Exception.Message } }
}

$exe = Get-ChildItem $dir -Filter '*Setup*.exe' | Select-Object -First 1
$r.instalador = $exe.Name; $r.sha256 = (Get-FileHash $exe.FullName).Hash
$r.servicioFitStoreAPI_antes = [bool](Get-Service FitStoreAPI -ErrorAction SilentlyContinue)

# Credenciales desechables generadas aquí; no salen de la Sandbox.
$pw = 'Fs!7-' + [guid]::NewGuid().ToString('N').Substring(0, 16)
$ini = Join-Path $env:TEMP 'respuesta.ini'
@"
[Setup]
OwnerName=Prueba Sandbox
OwnerEmail=prueba@example.invalid
OwnerPassword=$pw
OwnerPasswordConfirm=$pw
OwnerPin=123456
BackupPath=C:\ProgramData\FitStore POS\Backups
"@ | Out-File $ini -Encoding Unicode

$r.elevado = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$local = Join-Path $env:TEMP $exe.Name; Copy-Item $exe.FullName $local -Force
Paso "instalando $($exe.Name) (elevado=$($r.elevado))"; $t = Get-Date
$psi = New-Object System.Diagnostics.ProcessStartInfo $local, "/S `"/ANSWER=$ini`""
$psi.UseShellExecute = $false
try { $p = [System.Diagnostics.Process]::Start($psi) } catch { $r.errorArranque = $_.Exception.Message }
Start-Sleep 15; Captura '00-instalando'
if ($p) { $p.WaitForExit(); $r.proceso = @{ inicio = "$($p.StartTime)"; fin = "$($p.ExitTime)"; exitCode = $p.ExitCode } }
$desde = $t.AddMinutes(-1)
$r.eventos = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-CodeIntegrity/Operational', 'Application', 'Microsoft-Windows-AppLocker/EXE and DLL'; StartTime = $desde; Level = 1, 2, 3 } -ErrorAction SilentlyContinue | Select-Object -First 15 | ForEach-Object { "$($_.LogName) $($_.Id): " + $_.Message.Substring(0, [math]::Min(300, $_.Message.Length)) })
# Si el instalador se relanzó (UAC), esperar a que no quede ninguna copia corriendo.
$base = [IO.Path]::GetFileNameWithoutExtension($exe.Name)
for ($i = 0; $i -lt 180 -and (Get-Process $base -ErrorAction SilentlyContinue); $i++) { Start-Sleep 5 }
for ($i = 0; $i -lt 60 -and -not (Get-Service FitStoreAPI -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running'); $i++) { Start-Sleep 5 }
$r.instalacion = @{ exitCode = $p.ExitCode; segundos = [int]((Get-Date) - $t).TotalSeconds }
$r.logsInstalacion = @(Get-ChildItem 'C:\ProgramData\FitStore POS' -Recurse -Include *.log -ErrorAction SilentlyContinue | Select-Object -First 5 | ForEach-Object { @{ archivo = $_.FullName; final = (Get-Content $_.FullName -Tail 15) -join "`n" } })
Remove-Item $ini -ErrorAction SilentlyContinue
Paso "instalación exit $($p.ExitCode)"
$r.servicios = @(Get-Service FitStore* | ForEach-Object { @{ nombre = $_.Name; estado = "$($_.Status)" } })
$r.apiHealth = Http 'http://127.0.0.1:3001/api/health'
$r.webHealth = Http 'https://localhost:4173/__fitstore/health'
$r.licenciaStatus = Http 'http://127.0.0.1:3001/api/local-license/status'
# Escribir sin licencia: en la tienda debería permitirse; en el producto local daría 423.
$r.verify = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'C:\Program Files\FitStore POS\scripts\Verify-FitStore.ps1' 2>&1 | Out-String).Trim() -split "`n" | Select-Object -Last 8

Start-Process msedge.exe 'https://localhost:4173/' ; Start-Sleep 20; Captura '01-abierto'
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force

Paso 'desinstalando (conservar datos)'; $t = Get-Date
$u = Start-Process 'C:\Program Files\FitStore POS\Uninstall.exe' -ArgumentList '/S' -Wait -PassThru
for ($i = 0; $i -lt 60 -and (Get-Service FitStore* -ErrorAction SilentlyContinue); $i++) { Start-Sleep 5 }
Start-Sleep 10
$data = 'C:\ProgramData\FitStore POS'
$r.desinstalacion = [ordered]@{
  exitCode = $u.ExitCode; segundos = [int]((Get-Date) - $t).TotalSeconds
  serviciosRestantes = @(Get-Service FitStore* -ErrorAction SilentlyContinue | ForEach-Object Name)
  tareasRestantes = @(Get-ScheduledTask -TaskName 'FitStore POS*' -ErrorAction SilentlyContinue | ForEach-Object TaskName)
  carpetaProgramaExiste = Test-Path 'C:\Program Files\FitStore POS'
  registroExiste = Test-Path 'HKLM:\SOFTWARE\FitStore POS'
  datosConservados = Test-Path $data
  leeme = Test-Path "$data\DESINSTALADO_LEEME.txt"
  pgVersion = [bool](Get-ChildItem $data -Recurse -Filter PG_VERSION -ErrorAction SilentlyContinue | Select-Object -First 1)
  respaldos = @(Get-ChildItem "$data\Backups" -Recurse -File -ErrorAction SilentlyContinue).Count
}
Captura '02-desinstalado'
$r.fin = (Get-Date).ToString('o')
$r | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $out 'resultado.json') -Encoding utf8
Paso 'fin'
Set-Content (Join-Path $out 'LISTO') 'ok'
