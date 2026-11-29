# Corre dentro de Windows Sandbox al iniciar sesión. Deja el estado inicial y copia el .exe a Descargas con marca de Internet (para que SmartScreen actúe como en una descarga real).
$o = 'C:\Resultados\00-estado-inicial.txt'
"Fecha: $(Get-Date -Format s)" | Out-File $o
"Windows: $((Get-CimInstance Win32_OperatingSystem).Caption) $((Get-CimInstance Win32_OperatingSystem).BuildNumber)" | Out-File $o -Append
"node en PATH: $((Get-Command node -ErrorAction SilentlyContinue).Source)" | Out-File $o -Append
"psql en PATH: $((Get-Command psql -ErrorAction SilentlyContinue).Source)" | Out-File $o -Append
"Servicios postgres/FitStore/Norexos: $((Get-Service | Where-Object Name -match 'postgres|FitStore|Norexos|Nexora' | Select-Object -Expand Name) -join ', ')" | Out-File $o -Append
"Carpeta FitStore POS: $(Test-Path 'C:\Program Files\FitStore POS')" | Out-File $o -Append
$d = "$env:USERPROFILE\Downloads"; New-Item -ItemType Directory -Force $d | Out-Null
Copy-Item C:\Instalador\Norexos-Setup-0.1.1-prueba.exe $d
Set-Content -Path "$d\Norexos-Setup-0.1.1-prueba.exe" -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3"
"SHA256 copia: $((Get-FileHash "$d\Norexos-Setup-0.1.1-prueba.exe").Hash)" | Out-File $o -Append
"SHA256 esperado: $(Get-Content C:\Instalador\Norexos-Setup-0.1.1-prueba.exe.sha256.txt)" | Out-File $o -Append
explorer.exe $d
