import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";

const replacements = [
  [/Norexos-Setup-/g, "Norexos-Local-Setup-"],
  [/FitStore POS/g, "Nexora POS Local"],
  [/Norexos(?![ -]Local)/g, "Norexos Local"],
  [/Nexora POS(?! Local)/g, "Nexora POS Local"],
  [/Certificado FitStore/g, "Certificado Nexora Local"],
  [/FitStore - acceso/g, "Nexora Local - acceso"],
  [/FitStorePOS/g, "NexoraPOSLocal"],
  [/FitStorePostgreSQL/g, "NexoraLocalPostgreSQL"],
  [/FitStoreAPI/g, "NexoraLocalAPI"],
  [/FitStoreWeb/g, "NexoraLocalWeb"],
  [/FitStore_/g, "NexoraLocal_"],
  [/FitStore-/g, "NexoraLocal-"],
  [/fitstore/g, "nexoralocal"],
  [/(?<!\d)5434(?!\d)/g, "5544"],
  [/(?<!\d)3001(?!\d)/g, "4301"],
  [/(?<!\d)4173(?!\d)/g, "4473"],
];


// PowerShell que el perfil local agrega a Install-FitStore.ps1. Sin comillas invertidas ni "${":
// va dentro de String.raw. Los valores secretos (credencial, empresa) nunca se escriben en logs,
// mensajes de error ni en state.json; solo llegan al .env protegido con Protect-FitStoreFile.
const LICENSE_POWERSHELL = String.raw`function Read-LicenseIni {
  param([string]$Path)
  $result = @{}
  $section = ""
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match "^\s*\[(.+)\]\s*$") { $section = $Matches[1]; continue }
    if ($section -ne "License" -or $line -notmatch "^([^=]+)=(.*)$") { continue }
    $result[$Matches[1].Trim()] = $Matches[2].Trim()
  }
  return $result
}

function ConvertTo-LicenseCentralBase {
  param([string]$Value)
  $uri = $null
  if ([string]::IsNullOrWhiteSpace($Value) -or $Value -match '[\s"\x27\x60$;&|<>^%\\?#]' -or
      -not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$uri) -or
      $uri.Scheme -ne "https" -or [string]$uri.UserInfo -or -not $uri.Host) {
    throw "La dirección del servidor central de licencias debe ser una URL https válida, sin usuario, parámetros ni espacios."
  }
  return $uri.GetLeftPart([UriPartial]::Path).TrimEnd("/")
}

function Read-LicenseInput {
  param([string]$AnswerPath, [string]$InstallDir)
  $ini = Read-LicenseIni -Path $AnswerPath
  $base = ""
  if ($ini["CentralUrl"]) {
    $base = ConvertTo-LicenseCentralBase -Value ([string]$ini["CentralUrl"])
  } else {
    $config = Join-Path $InstallDir "config\licencia-central.json"
    if (Test-Path -LiteralPath $config -PathType Leaf) {
      $json = Read-FitStoreJson -Path $config
      if (($json.PSObject.Properties.Name -contains "baseUrl") -and [string]$json.baseUrl) {
        $base = ConvertTo-LicenseCentralBase -Value ([string]$json.baseUrl)
      }
    }
  }
  # Mientras el valor sea el marcador (host .invalid) no se escribe nada y todo sigue local.
  if ($base -and ([Uri]$base).Host.EndsWith(".invalid", [StringComparison]::OrdinalIgnoreCase)) { $base = "" }
  $token = [string]$ini["RenewToken"]
  if ($token -and $token -notmatch '^[A-Za-z0-9._~+/=-]{32,512}$') { throw "La credencial de renovación recibida no tiene el formato esperado." }
  $tenant = [string]$ini["TenantId"]
  if ($tenant -and $tenant -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw "El código de empresa recibido no tiene el formato esperado (UUID)." }
  return @{ CentralBase = $base; RenewToken = $token; TenantId = $tenant }
}

function Get-LicenseEnvLines {
  param($Paths)
  $given = $script:LicenseInput
  $renewUrl = Get-ExistingEnvValue -Path $Paths.Env -Name "PRODUCT_LOCAL_LICENSE_RENEW_URL"
  $trialUrl = Get-ExistingEnvValue -Path $Paths.Env -Name "PRODUCT_LOCAL_LICENSE_TRIAL_URL"
  if ($given.CentralBase) {
    $renewUrl = "$($given.CentralBase)/api/license/renew"
    $trialUrl = "$($given.CentralBase)/api/license/trial"
  }
  $token = $given.RenewToken
  if (-not $token) { $token = Get-ExistingEnvValue -Path $Paths.Env -Name "PRODUCT_LOCAL_LICENSE_RENEW_TOKEN" }
  $tenant = $given.TenantId
  if (-not $tenant) { $tenant = Get-ExistingEnvValue -Path $Paths.Env -Name "PRODUCT_LOCAL_TENANT_ID" }
  if (-not $renewUrl -and -not $trialUrl) {
    Write-FitStoreLog -InstallDir $Paths.Install -Message "Sin servidor central de licencias configurado: la licencia y la prueba de 7 días funcionan solo en este equipo."
  } elseif (-not $token) {
    Write-FitStoreLog -InstallDir $Paths.Install -Level "AVISO" -Message "Hay servidor central de licencias pero falta la credencial de renovación: la prueba se registra, la renovación en línea no funcionará."
  } elseif (-not $tenant) {
    Write-FitStoreLog -InstallDir $Paths.Install -Level "AVISO" -Message "Hay credencial de renovación pero falta el código de empresa: el servidor central rechazará la renovación."
  }
  $out = @()
  if ($renewUrl) { $out += "PRODUCT_LOCAL_LICENSE_RENEW_URL=$renewUrl" }
  if ($trialUrl) { $out += "PRODUCT_LOCAL_LICENSE_TRIAL_URL=$trialUrl" }
  if ($token) { $out += "PRODUCT_LOCAL_LICENSE_RENEW_TOKEN=$token" }
  if ($tenant) { $out += "PRODUCT_LOCAL_TENANT_ID=$tenant" }
  return $out
}
`;

// NSIS: el parámetro /LICENSE_CENTRAL_URL= y las claves [License] del /ANSWER pasan al archivo
// temporal protegido (nunca a la línea de comandos de PowerShell ni al registro de instalación).
const NSIS_LICENSE = {
  vars: "Var LicenseCentralUrl\nVar LicenseRenewToken\nVar LicenseTenantId\n",
  commandLine: '  ${GetOptions} $0 "/LICENSE_CENTRAL_URL=" $LicenseCentralUrl\n',
  readIni: [
    '    ReadINIStr $LicenseRenewToken $1 "License" "RenewToken"',
    '    ReadINIStr $LicenseTenantId $1 "License" "TenantId"',
    '    ${If} $LicenseCentralUrl == ""',
    '      ReadINIStr $LicenseCentralUrl $1 "License" "CentralUrl"',
    "    ${EndIf}",
    "",
  ].join("\n"),
  validate: [
    '  ${If} $LicenseCentralUrl != ""',
    "    StrCpy $0 $LicenseCentralUrl 8",
    '    ${If} $0 != "https://"',
    '      MessageBox MB_ICONSTOP "La dirección del servidor central de licencias debe empezar con https://. No se modificó nada." /SD IDOK',
    "      SetErrorLevel 5",
    "      Abort",
    "    ${EndIf}",
    "  ${EndIf}",
    "",
  ].join("\n"),
  writeIni: [
    '  ${If} $LicenseCentralUrl != ""',
    '    WriteINIStr $AnswerFile "License" "CentralUrl" "$LicenseCentralUrl"',
    "  ${EndIf}",
    '  ${If} $LicenseRenewToken != ""',
    '    WriteINIStr $AnswerFile "License" "RenewToken" "$LicenseRenewToken"',
    "  ${EndIf}",
    '  ${If} $LicenseTenantId != ""',
    '    WriteINIStr $AnswerFile "License" "TenantId" "$LicenseTenantId"',
    "  ${EndIf}",
    "",
  ].join("\n"),
  clear: '  StrCpy $LicenseRenewToken ""\n  StrCpy $LicenseTenantId ""\n',
};

function transform(content) {
  return replacements.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), content)
    .replaceAll('!define PRODUCT_NAME "Nexora POS"', '!define PRODUCT_NAME "Nexora POS Local"')
    .replaceAll("Nexora-POS-Setup-", "Nexora-POS-Local-Setup-");
}

function profileFile(source, target) {
  mkdirSync(join(target, ".."), { recursive: true });
  let content = readFileSync(source, "utf8");
  if (basename(source) === "Install-FitStore.ps1") {
    content = content.replace(
      '  Remove-Item -LiteralPath (Join-Path $desktop "FitStore POS.lnk") -Force -ErrorAction SilentlyContinue',
      '  # El producto local conserva los accesos de otras instalaciones.',
    );
    const envAnchor = '  $encoding = [Text.UTF8Encoding]::new($false)';
    if (!content.includes(envAnchor)) throw new Error("Falta el punto de configuración local de la API.");
    content = content.replace(envAnchor, `  $localKey = [IO.File]::ReadAllText((Join-Path $Paths.Install "runtime\\license-public-key.pem")).Trim().Replace("\x60r", "").Replace("\x60n", "\\n")
  $localState = Read-FitStoreJson -Path $Paths.State
  $lines += @(
    "PRODUCT_LOCAL_LICENSE=required",
    "PRODUCT_LOCAL_INSTALLATION_ID=$([string]$localState.installationId)",
    "PRODUCT_LOCAL_LICENSE_DIR=$(Join-Path $Paths.Data 'license')",
    "PRODUCT_LOCAL_LICENSE_PUBLIC_KEY=$localKey"
  )
  # Servidor central, credencial de renovación y empresa: solo si vienen (o ya estaban); nunca vacías.
  $lines += @(Get-LicenseEnvLines -Paths $Paths)
${envAnchor}`);
    const functionAnchor = "function Write-EnvironmentFile {";
    if (!content.includes(functionAnchor)) throw new Error("Falta Write-EnvironmentFile para la licencia central.");
    content = content.replace(functionAnchor, () => `${LICENSE_POWERSHELL}\n${functionAnchor}`);
    const answerAnchor = '$answer = Read-SetupIni -Path $RespuestaPath';
    if (!content.includes(answerAnchor)) throw new Error("Falta la lectura de respuestas para la licencia central.");
    content = content.replace(answerAnchor, () => `${answerAnchor}\n# Valida pronto la entrada de licencia: un valor inválido corta antes de tocar el sistema.\n$script:LicenseInput = Read-LicenseInput -AnswerPath $RespuestaPath -InstallDir $InstallDir`);
    const stateAnchor = 'Write-EnvironmentFile -Paths $paths -Secrets $secrets';
    if (!content.includes(stateAnchor)) throw new Error("Falta el punto de instalación de la licencia local.");
    content = content.replace(stateAnchor, () => `if (-not ($state.PSObject.Properties.Name -contains 'installationId')) {
  $state | Add-Member -NotePropertyName installationId -NotePropertyValue ([Guid]::NewGuid().ToString('N')) -Force
  Write-FitStoreJson -Path $paths.State -Value $state -Protect
}
New-FitStoreDirectory -Path (Join-Path $paths.Data 'license')
${stateAnchor}
$script:LicenseInput = $null`);
  }
  if (basename(source) === "FitStore.Common.ps1") {
    const aclAnchor = '    $logDir = Join-Path $Paths.Logs $account[0]';
    if (!content.includes(aclAnchor)) throw new Error("Falta el punto ACL del servicio de API.");
    content = content.replace(aclAnchor, `    if ($account[0] -eq 'FitStoreAPI') {
      $licenseDir = Join-Path $Paths.Data 'license'
      New-FitStoreDirectory -Path $licenseDir
      $licenseAcl = [IO.Directory]::GetAccessControl($licenseDir, [Security.AccessControl.AccessControlSections]::Access)
      $licenseAcl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity, 'Modify', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
      [IO.Directory]::SetAccessControl($licenseDir, $licenseAcl)
    }
${aclAnchor}`);
  }
  if (basename(source) === "FitStore.nsi") {
    const initAnchor = "Function .onInit\n";
    if (!content.includes(initAnchor))
      throw new Error("Falta .onInit para proteger la carpeta local.");
    for (const anchor of [
      "Var InstallerSession\n",
      '  ${GetOptions} $0 "/ANSWER=" $1\n',
      '    ReadINIStr $BackupPath $1 "Setup" "BackupPath"\n',
      '    StrCpy $1 ""\n  ${EndIf}\n',
      '  WriteINIStr $AnswerFile "Setup" "BackupPath" "$BackupPath"\n',
      '  StrCpy $OwnerPin ""\n',
    ]) if (!content.includes(anchor)) throw new Error(`Falta el punto NSIS de licencia central: ${anchor.trim()}`);
    content = content
      .replace("Var InstallerSession\n", () => `Var InstallerSession\n${NSIS_LICENSE.vars}`)
      .replace('  ${GetOptions} $0 "/ANSWER=" $1\n', (match) => `${NSIS_LICENSE.commandLine}${match}`)
      .replace('    ReadINIStr $BackupPath $1 "Setup" "BackupPath"\n', (match) => `${match}${NSIS_LICENSE.readIni}`)
      .replace('    StrCpy $1 ""\n  ${EndIf}\n', (match) => `${match}${NSIS_LICENSE.validate}`)
      .replace('  WriteINIStr $AnswerFile "Setup" "BackupPath" "$BackupPath"\n', (match) => `${match}${NSIS_LICENSE.writeIni}`)
      .replace('  StrCpy $OwnerPin ""\n', (match) => `${match}${NSIS_LICENSE.clear}`);
    content = content.replace(
      initAnchor,
      `${initAnchor}  \${If} $INSTDIR != "$PROGRAMFILES64\\Nexora POS Local"
    MessageBox MB_ICONSTOP "El producto local solo puede instalarse en C:\\Program Files\\Nexora POS Local. Se rechazó la carpeta elegida para proteger la instalación de la tienda."
    SetErrorLevel 4
    Abort
  \${EndIf}
`,
    );
  }
  writeFileSync(target, transform(content), "utf8");
}

export function applyProductLocalProfile({ source, target, nsi, nsiOut = join(target, "FitStore.nsi") }) {
  for (const [directory, extension] of [["scripts", ".ps1"], ["service", ".template"], ["runtime", ".mjs"], ["tests", ".ps1"]]) {
    const from = join(source, directory);
    if (!existsSync(from)) throw new Error(`Falta ${from}`);
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(extension)) continue;
      if (directory === "tests" && entry.name !== "Windows-Smoke.ps1") continue;
      const outputName = directory === "service" ? entry.name.replaceAll("FitStoreAPI", "NexoraLocalAPI").replaceAll("FitStoreWeb", "NexoraLocalWeb") : entry.name;
      profileFile(join(from, entry.name), join(target, directory, outputName));
      if (source === target && outputName !== entry.name) unlinkSync(join(target, directory, entry.name));
    }
  }
  const icon = join(source, "assets", "fitstore.ico");
  if (!existsSync(icon)) throw new Error(`Falta ${icon}`);
  mkdirSync(join(target, "assets"), { recursive: true });
  copyFileSync(icon, join(target, "assets", "nexoralocal.ico"));
  profileFile(nsi, nsiOut);
  const script = readFileSync(nsiOut, "utf8");
  if (script.includes("FitStore POS") || script.includes("FitStorePOS")) {
    throw new Error(`La identidad anterior permanece en ${basename(nsiOut)}`);
  }
  return nsiOut;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, target, nsi, nsiOut] = process.argv.slice(2);
  if (!source || !target || !nsi || !nsiOut) throw new Error("Uso: product-local-profile.mjs origen destino nsi nsiSalida");
  applyProductLocalProfile({ source, target, nsi, nsiOut });
}
