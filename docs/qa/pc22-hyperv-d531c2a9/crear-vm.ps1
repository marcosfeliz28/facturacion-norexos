# PC-22: VM Hyper-V desechable (sin red) con Windows 11 Pro desatendido. Se borra al terminar.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$vm = 'PC22-d531c2a9'
$dir = "C:\Hyper-V\$vm"
$winIso = 'C:\Hyper-V\FitStore-INST2\media\Windows11_Client_x64_es-es_26300_9457.iso'
New-Item -ItemType Directory -Force $dir | Out-Null

# Credencial de prueba desechable: solo vive en el scratchpad y dentro de la VM.
$pwFile = Join-Path $here 'vm-pw.txt'
if (-not (Test-Path $pwFile)) { Set-Content $pwFile ('Vm!9-' + [guid]::NewGuid().ToString('N').Substring(0, 18)) -NoNewline }
$pw = Get-Content $pwFile -Raw

$xml = (Get-Content (Join-Path $here 'autounattend.template.xml') -Raw).Replace('__PW__', [Security.SecurityElement]::Escape($pw))
$stage = Join-Path $here 'unattend-iso'; New-Item -ItemType Directory -Force $stage | Out-Null
Set-Content (Join-Path $stage 'autounattend.xml') $xml -Encoding UTF8

# ISO con autounattend.xml usando IMAPI2 (sin ADK).
$isoOut = "$dir\unattend.iso"
$fsi = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
$fsi.FileSystemsToCreate = 3; $fsi.VolumeName = 'UNATTEND'
$fsi.Root.AddTree($stage, $false)
$img = $fsi.CreateResultImage()
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Runtime.InteropServices.ComTypes;
public static class IsoW { public static void Save(object s, string p) { var st = (IStream)s; using (var f = File.Create(p)) { var b = new byte[65536]; var pr = System.Runtime.InteropServices.Marshal.AllocHGlobal(4);
  while (true) { st.Read(b, b.Length, pr); int n = System.Runtime.InteropServices.Marshal.ReadInt32(pr); if (n <= 0) break; f.Write(b, 0, n); } } } }
'@
[IsoW]::Save($img.ImageStream, $isoOut)
Remove-Item $stage -Recurse -Force

if (Get-VM $vm -ErrorAction SilentlyContinue) { throw "La VM $vm ya existe" }
New-VM -Name $vm -Generation 2 -MemoryStartupBytes 6GB -NewVHDPath "$dir\disco.vhdx" -NewVHDSizeBytes 64GB -Path $dir | Out-Null
Set-VM $vm -ProcessorCount 4 -StaticMemory -AutomaticCheckpointsEnabled $false -CheckpointType Disabled
Get-VMNetworkAdapter -VMName $vm | Disconnect-VMNetworkAdapter   # sin red
Set-VMFirmware $vm -SecureBootTemplate MicrosoftWindows
try { Set-VMKeyProtector -VMName $vm -NewLocalKeyProtector; Enable-VMTPM -VMName $vm; 'TPM virtual activado' } catch { "sin TPM virtual (se usa LabConfig): $($_.Exception.Message)" }
$dvd = Add-VMDvdDrive -VMName $vm -Path $winIso -Passthru
Add-VMDvdDrive -VMName $vm -Path $isoOut
Set-VMFirmware $vm -FirstBootDevice $dvd
"VM creada: $vm"
