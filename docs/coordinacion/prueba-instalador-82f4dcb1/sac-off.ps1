# Solo dentro de Windows Sandbox (aprobado por Marcos el 29-nov): apaga Smart App Control para poder probar el .exe sin firma.
$o = 'C:\Resultados\01-sac-off.txt'
"Antes: $((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy').VerifiedAndReputablePolicyState)" | Out-File $o
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState -Value 0
"Después: $((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy').VerifiedAndReputablePolicyState)" | Out-File $o -Append
& "$env:SystemRoot\System32\CiTool.exe" --refresh --json 2>&1 | Out-File $o -Append
"Fin $(Get-Date -Format s)" | Out-File $o -Append
