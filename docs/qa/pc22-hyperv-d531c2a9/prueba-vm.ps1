# Corre DENTRO de la VM por PowerShell Direct (sesión administradora). C:\prueba tiene el instalador.
param([string]$Fase = 'instalar', [switch]$NodeEnPath)
# Corrida B: simula el arreglo poniendo el Node incluido en el PATH que heredan los procesos hijos.
if ($NodeEnPath) { $env:PATH = "C:\Program Files\FitStore POS\runtime\node;$env:PATH"; $Fase2 = "$Fase-node" }
$ErrorActionPreference = 'Continue'
$dir = 'C:\prueba'; $out = Join-Path $dir 'salida'; New-Item -ItemType Directory -Force $out | Out-Null
$rf = Join-Path $out "resultado-$(if ($Fase2) { $Fase2 } else { $Fase }).json"
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
[System.Net.ServicePointManager]::SecurityProtocol = 'Tls12'
function Http($url) {
  try { $x = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 20; @{ status = [int]$x.StatusCode; body = $x.Content.Substring(0, [math]::Min(300, $x.Content.Length)) } }
  catch { @{ status = [int]$_.Exception.Response.StatusCode; error = $_.Exception.Message } }
}
$r = [ordered]@{ fase = $Fase; inicio = (Get-Date).ToString('o'); windows = (Get-CimInstance Win32_OperatingSystem).Caption + ' ' + [Environment]::OSVersion.Version }
$r.servicioFitStoreAPI_antes = [bool](Get-Service FitStoreAPI -ErrorAction SilentlyContinue)
try { $r.smartAppControl = "$((Get-MpComputerStatus).SmartAppControlState)" } catch {}

if ($Fase -eq 'instalar') {
  $exe = Get-ChildItem $dir -Filter '*Setup*.exe' | Select-Object -First 1
  $r.instalador = $exe.Name; $r.sha256 = (Get-FileHash $exe.FullName).Hash
  Unblock-File $exe.FullName
  $pw = 'Fs!7-' + [guid]::NewGuid().ToString('N').Substring(0, 16)   # dueño desechable, no sale de la VM
  $ini = Join-Path $env:TEMP 'respuesta.ini'
  @"
[Setup]
OwnerName=Prueba VM
OwnerEmail=prueba@example.invalid
OwnerPassword=$pw
OwnerPasswordConfirm=$pw
OwnerPin=123456
"@ | Out-File $ini -Encoding Unicode
  $t = Get-Date
  try {
    $psi = New-Object System.Diagnostics.ProcessStartInfo $exe.FullName, "/S /ANSWER=$ini"
    $psi.UseShellExecute = $false
    $p = [System.Diagnostics.Process]::Start($psi); $p.WaitForExit()
    $r.instalacion = @{ exitCode = $p.ExitCode; segundos = [int]((Get-Date) - $t).TotalSeconds }
  } catch { $r.instalacion = @{ error = $_.Exception.Message } }
  Remove-Item $ini -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 36 -and -not (Get-Service FitStoreAPI -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running'); $i++) { Start-Sleep 5 }
  Start-Sleep 15
  $r.servicios = @(Get-Service FitStore* | ForEach-Object { @{ nombre = $_.Name; estado = "$($_.Status)"; inicio = "$($_.StartType)" } })
  $r.apiHealth = Http 'http://127.0.0.1:3001/api/health'
  $r.webHealth = Http 'https://localhost:4173/__fitstore/health'
  $r.webInicio = Http 'https://localhost:4173/'
  $r.licenciaStatus = Http 'http://127.0.0.1:3001/api/local-license/status'
  $v = 'C:\Program Files\FitStore POS\scripts\Verify-FitStore.ps1'
  if (Test-Path $v) { $r.verify = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $v 2>&1 | Out-String).Trim() -split "`n" | Select-Object -Last 10 }
  $r.eventosBloqueo = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-CodeIntegrity/Operational'; StartTime = $t.AddMinutes(-1); Id = 3033, 3077 } -ErrorAction SilentlyContinue | Select-Object -First 3 | ForEach-Object { $_.Message.Substring(0, [math]::Min(250, $_.Message.Length)) })
  # Abrir la app en el escritorio del usuario con sesión iniciada (autologon) para la captura desde el anfitrión.
  $a = New-ScheduledTaskAction -Execute 'msedge.exe' -Argument '--no-first-run https://localhost:4173/'
  Register-ScheduledTask -TaskName 'abrir-app' -Action $a -Principal (New-ScheduledTaskPrincipal -UserId 'prueba' -LogonType Interactive) -Force | Out-Null
  Start-ScheduledTask 'abrir-app'
}

if ($Fase -eq 'desinstalar') {
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force
  $t = Get-Date
  $u = 'C:\Program Files\FitStore POS\Uninstall.exe'
  if (Test-Path $u) { $p = Start-Process $u -ArgumentList '/S' -PassThru; $null = $p.Handle; $p.WaitForExit(); $r.exitCode = $p.ExitCode } else { $r.exitCode = 'sin Uninstall.exe' }
  for ($i = 0; $i -lt 60 -and (Get-Service FitStore* -ErrorAction SilentlyContinue); $i++) { Start-Sleep 5 }
  Start-Sleep 10
  $data = 'C:\ProgramData\FitStore POS'
  $r.desinstalacion = [ordered]@{
    segundos = [int]((Get-Date) - $t).TotalSeconds
    serviciosRestantes = @(Get-Service FitStore* -ErrorAction SilentlyContinue | ForEach-Object Name)
    tareasRestantes = @(Get-ScheduledTask -TaskName 'FitStore*' -ErrorAction SilentlyContinue | ForEach-Object TaskName)
    puertosEscuchando = @(Get-NetTCPConnection -State Listen -LocalPort 3001, 4173, 5434 -ErrorAction SilentlyContinue | ForEach-Object LocalPort)
    carpetaProgramaExiste = Test-Path 'C:\Program Files\FitStore POS'
    registroExiste = Test-Path 'HKLM:\SOFTWARE\FitStore POS'
    datosConservados = Test-Path $data
    leeme = Test-Path "$data\DESINSTALADO_LEEME.txt"
    pgVersion = [bool](Get-ChildItem $data -Recurse -Filter PG_VERSION -ErrorAction SilentlyContinue | Select-Object -First 1)
    respaldos = @(Get-ChildItem "$data\Backups" -Recurse -File -ErrorAction SilentlyContinue).Count
  }
  $r.servicioFitStoreAPI_despues = [bool](Get-Service FitStoreAPI -ErrorAction SilentlyContinue)
}
$r.fin = (Get-Date).ToString('o')
$r | ConvertTo-Json -Depth 6 | Set-Content $rf -Encoding utf8
Get-Content $rf -Raw
