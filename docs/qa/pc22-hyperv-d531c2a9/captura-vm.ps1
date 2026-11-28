# Captura la pantalla de la VM desde el anfitrión (API de Hyper-V) y la guarda como PNG.
param([Parameter(Mandatory)][string]$Salida, [string]$Vm = 'PC22-d531c2a9', [int]$W = 1280, [int]$H = 800)
Add-Type -AssemblyName System.Drawing
$cs = Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_ComputerSystem -Filter "ElementName='$Vm'"
$sd = Get-CimAssociatedInstance -InputObject $cs -ResultClassName Msvm_VirtualSystemSettingData | Where-Object VirtualSystemType -eq 'Microsoft:Hyper-V:System:Realized'
$svc = Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_VirtualSystemManagementService
$res = Invoke-CimMethod -InputObject $svc -MethodName GetVirtualSystemThumbnailImage -Arguments @{ TargetSystem = $sd; WidthPixels = [uint16]$W; HeightPixels = [uint16]$H }
[byte[]]$data = $res.ImageData
$bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format16bppRgb565)
$rect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
$bd = $bmp.LockBits($rect, 'WriteOnly', $bmp.PixelFormat)
[System.Runtime.InteropServices.Marshal]::Copy($data, 0, $bd.Scan0, $data.Length)
$bmp.UnlockBits($bd); $bmp.Save($Salida, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
"captura: $Salida"
