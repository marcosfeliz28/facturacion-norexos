$o='C:\Resultados\11-tras-desinstalar.txt'
"Hora: $(Get-Date -Format s)" | Out-File $o
"Procesos: $((Get-Process | Where-Object { $_.Name -match 'postgres|node|winsw|FitStore|Norexos|Nexora' -or $_.Path -match 'FitStore' } | ForEach-Object { "$($_.Name)($($_.Id))" }) -join ', ')" | Out-File $o -Append
"Servicios: $((Get-Service | Where-Object Name -match 'postgres|FitStore|Norexos|Nexora' | ForEach-Object { "$($_.Name)=$($_.Status)" }) -join ', ')" | Out-File $o -Append
foreach ($p in 'C:\Program Files\FitStore POS','C:\ProgramData\FitStore POS',"$env:LOCALAPPDATA\FitStore POS","$env:APPDATA\FitStore POS","$env:PUBLIC\Desktop\Norexos.lnk","$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Norexos") {
  if (Test-Path $p) { $n = (Get-ChildItem $p -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object).Count; "QUEDA: $p ($n elementos)" | Out-File $o -Append } else { "no existe: $p" | Out-File $o -Append }
}
Get-ChildItem "$env:ProgramData\Microsoft\Windows\Start Menu\Programs","$env:PUBLIC\Desktop","$env:USERPROFILE\Desktop" -Recurse -ErrorAction SilentlyContinue | Where-Object Name -match 'Norexos|Nexora|FitStore' | ForEach-Object { "Acceso directo que queda: $($_.FullName)" } | Out-File $o -Append
"Clave desinstalar: $(Test-Path 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FitStorePOS')" | Out-File $o -Append
"Claves HKLM\Software con FitStore/Norexos: $((Get-ChildItem HKLM:\Software -ErrorAction SilentlyContinue | Where-Object PSChildName -match 'FitStore|Norexos|Nexora' | Select-Object -Expand PSChildName) -join ', ')" | Out-File $o -Append
"Tareas programadas: $((Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object TaskName -match 'FitStore|Norexos|Nexora' | Select-Object -Expand TaskName) -join ', ')" | Out-File $o -Append
"Reglas firewall: $((Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object DisplayName -match 'FitStore|Norexos|Nexora' | Select-Object -Expand DisplayName) -join ', ')" | Out-File $o -Append
"Certificados: $((Get-ChildItem Cert:\LocalMachine\Root,Cert:\LocalMachine\My -ErrorAction SilentlyContinue | Where-Object Subject -match 'FitStore|Norexos|Nexora|localhost' | ForEach-Object { "$($_.PSParentPath.Split(':')[-1]) $($_.Subject)" }) -join '; ')" | Out-File $o -Append
"Puertos escuchando: $((Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -in 4000,4173,4301,4473,5432,5433,5544 | Select-Object -Expand LocalPort | Sort-Object -Unique) -join ', ')" | Out-File $o -Append
