$o='C:\Resultados\13-paso5-verificar.txt'
$d='C:\Mi Tienda\Norexos POS'
"Carpeta con espacios existe: $(Test-Path $d)" | Out-File $o
"InstallLocation registrado: $((Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FitStorePOS' -ErrorAction SilentlyContinue).InstallLocation)" | Out-File $o -Append
"Program Files\FitStore POS existe: $(Test-Path 'C:\Program Files\FitStore POS')" | Out-File $o -Append
"node del sistema: $(& where.exe node 2>&1) / $(& node -v 2>&1)" | Out-File $o -Append
Get-CimInstance Win32_Service | Where-Object Name -match 'FitStore' | ForEach-Object { "Servicio $($_.Name) $($_.State): $($_.PathName)" } | Out-File $o -Append
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object { "node en ejecución: $($_.ExecutablePath)" } | Out-File $o -Append
"health: $(& curl.exe -sk -m 10 https://localhost:4173/api/health 2>&1)" | Out-File $o -Append
