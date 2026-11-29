# Aborta a la fuerza el instalador a mitad (el botón Cancelar y la X están deshabilitados durante la copia) y deja el estado.
$o = 'C:\Resultados\06-abortar.txt'
"Hora: $(Get-Date -Format s)" | Out-File $o
Get-Process | Where-Object { $_.Name -match 'Norexos|powershell|postgres|node|winsw|FitStore' } | Select-Object Name,Id,Path | Format-Table -AutoSize | Out-String -Width 250 | Out-File $o -Append
"--- taskkill del setup ---" | Out-File $o -Append
& taskkill.exe /F /T /IM Norexos-Setup-0.1.1-prueba.exe 2>&1 | Out-File $o -Append
Start-Sleep 5
"--- después ---" | Out-File $o -Append
Get-Process | Where-Object { $_.Name -match 'Norexos|postgres|node|winsw|FitStore' } | Select-Object Name,Id | Format-Table | Out-String | Out-File $o -Append
"Carpeta instalación: $(Test-Path 'C:\Program Files\FitStore POS')" | Out-File $o -Append
"ProgramData: $(Test-Path 'C:\ProgramData\FitStore POS')" | Out-File $o -Append
"Servicios: $((Get-Service | Where-Object Name -match 'postgres|FitStore|Norexos|Nexora' | ForEach-Object { "$($_.Name)=$($_.Status)" }) -join ', ')" | Out-File $o -Append
"Clave desinstalar: $(Test-Path 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FitStorePOS')" | Out-File $o -Append
