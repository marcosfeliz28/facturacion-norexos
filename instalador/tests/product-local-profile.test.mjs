import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyProductLocalProfile } from "../tools/product-local-profile.mjs";

test("perfil local separa identidad, datos y puertos de la tienda", () => {
  const root = mkdtempSync(join(tmpdir(), "nexora-local-"));
  try {
    const source = join(import.meta.dirname, "..");
    const nsi = join(import.meta.dirname, "..", "installer", "FitStore.nsi");
    applyProductLocalProfile({ source, target: root, nsi });
    const common = readFileSync(join(root, "scripts", "FitStore.Common.ps1"), "utf8");
    const installer = readFileSync(join(root, "FitStore.nsi"), "utf8");
    assert.match(common, /Nexora POS Local/);
    assert.match(common, /NexoraLocalPostgreSQL/);
    assert.match(common, /5544/);
    assert.match(common, /nexoralocal/);
    assert.match(common, /licenseAcl\.SetAccessRule/);
    assert.doesNotMatch(common, /FitStore POS|FitStorePostgreSQL|5434/);
    assert.match(installer, /Norexos-Local-Setup/);
    assert.match(installer, /NexoraPOSLocal/);
    assert.doesNotMatch(installer, /FitStorePOS|FitStore POS/);
    assert.match(installer, /\$PROGRAMFILES64\\Nexora POS Local/);
    assert.doesNotMatch(installer, /\$PROGRAMFILES64\\FitStore POS/);
    assert.match(
      installer,
      /Function \.onInit\s+\$\{If\} \$INSTDIR != "\$PROGRAMFILES64\\Nexora POS Local"/,
    );
    assert.match(installer, /SetErrorLevel 4\s+Abort\s+\$\{EndIf\}/);
    assert.match(
      installer,
      /proteger la instalación de la tienda/,
    );
    const service = readFileSync(join(root, "service", "NexoraLocalAPI.xml.template"), "utf8");
    assert.match(service, /<id>NexoraLocalAPI<\/id>/);
    assert.match(service, /<depend>NexoraLocalPostgreSQL<\/depend>/);
    const install = readFileSync(join(root, "scripts", "Install-FitStore.ps1"), "utf8");
    assert.match(install, /CREATE DATABASE nexoralocal OWNER nexoralocal/);
    assert.match(install, /PRODUCT_LOCAL_LICENSE=required/);
    assert.match(install, /installationId.*NewGuid/);
    assert.match(install, /PRODUCT_LOCAL_LICENSE_DIR=/);
    // El código de empresa del cliente (decisión 5 del 28-nov) se conserva entre actualizaciones.
    assert.match(install, /\$lines \+= @\(Get-LicenseEnvLines -Paths \$Paths\)/);
    assert.match(install, /-TemplateName "NexoraLocalAPI"/);
    assert.match(install, /-TemplateName "NexoraLocalWeb"/);
    assert.doesNotMatch(install, /FitStoreAPI|FitStoreWeb/);
    assert.match(install, /postgre[sS]qlPort = 5544/);
    assert.match(install, /Norexos Local\.lnk/);
    assert.doesNotMatch(install, /"Nexora POS\.lnk"/);
    assert.doesNotMatch(install, /Remove-Item[^\n]+Norexos Local\.lnk/);
    const uninstall = readFileSync(join(root, "scripts", "Uninstall-FitStore.ps1"), "utf8");
    assert.match(uninstall, /ProgramData\\Nexora POS Local/);
    assert.doesNotMatch(uninstall, /"Nexora POS\.lnk"/);
    const smoke = readFileSync(join(root, "tests", "Windows-Smoke.ps1"), "utf8");
    assert.doesNotMatch(smoke, /FitStore POS|FitStoreAPI|FitStoreWeb|4173|3001|5434/);
    assert.equal(readFileSync(join(source, "scripts", "FitStore.Common.ps1"), "utf8").includes("NexoraLocalPostgreSQL"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("el perfil se aplica al payload en sitio antes del manifiesto", () => {
  const root = mkdtempSync(join(tmpdir(), "nexora-payload-"));
  try {
    const source = join(import.meta.dirname, "..");
    for (const directory of ["scripts", "service", "runtime", "assets", "tests"]) {
      cpSync(join(source, directory), join(root, directory), { recursive: true });
    }
    applyProductLocalProfile({ source: root, target: root, nsi: join(source, "installer", "FitStore.nsi") });
    assert.equal(existsSync(join(root, "service", "FitStoreAPI.xml.template")), false);
    assert.equal(existsSync(join(root, "service", "NexoraLocalAPI.xml.template")), true);
    assert.equal(existsSync(join(root, "assets", "nexoralocal.ico")), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("el constructor exige clave pública real y activa licencia en la web local", () => {
  const build = readFileSync(join(import.meta.dirname, "..", "build.ps1"), "utf8");
  assert.match(build, /VITE_PRODUCT_LOCAL_LICENSE = "required"/);
  assert.match(build, /NEXORA_LICENSE_PUBLIC_KEY/);
  assert.match(build, /asymmetricKeyType!=='ed25519'/);
});

test("el perfil local entrega servidor central, credencial y empresa solo cuando vienen", () => {
  const root = mkdtempSync(join(tmpdir(), "nexora-licencia-"));
  try {
    const source = join(import.meta.dirname, "..");
    applyProductLocalProfile({ source, target: root, nsi: join(source, "installer", "FitStore.nsi") });
    const install = readFileSync(join(root, "scripts", "Install-FitStore.ps1"), "utf8");
    const installer = readFileSync(join(root, "FitStore.nsi"), "utf8");
    // Variables: solo se emiten cuando tienen valor y se conservan entre actualizaciones.
    for (const name of ["RENEW_URL", "TRIAL_URL", "RENEW_TOKEN", "TENANT_ID"]) {
      assert.match(install, new RegExp(`if \\(\\$\\w+\\) \\{ \\$out \\+= "PRODUCT_LOCAL_\\w*${name}=`));
    }
    assert.doesNotMatch(install, /"PRODUCT_LOCAL_LICENSE_RENEW_URL=\$\(Get-ExistingEnvValue/);
    assert.match(install, /\/api\/license\/renew"/);
    assert.match(install, /\/api\/license\/trial"/);
    assert.match(install, /Get-ExistingEnvValue -Path \$Paths\.Env -Name "PRODUCT_LOCAL_LICENSE_RENEW_TOKEN"/);
    // Solo https, sin usuario/parámetros; el marcador .invalid no escribe nada.
    assert.match(install, /\$uri\.Scheme -ne "https"/);
    assert.match(install, /EndsWith\("\.invalid"/);
    assert.match(install, /config\\licencia-central\.json/);
    // La entrada se valida antes de tocar el sistema.
    assert.ok(install.indexOf("$script:LicenseInput = Read-LicenseInput") < install.indexOf("Install-MicrosoftRuntime -Paths $paths\n"));
    assert.ok(install.indexOf("$script:LicenseInput = Read-LicenseInput") > install.indexOf("$answer = Read-SetupIni"));
    // Sin secretos en logs ni estado.
    assert.doesNotMatch(install, /Write-(Host|Output|FitStoreLog)[^\n]*\$(token|tenant|given\.(RenewToken|TenantId))/);
    assert.doesNotMatch(install, /Add-Member[^\n]*(RenewToken|TenantId)/);
    assert.doesNotMatch(install, /throw [^\n]*\$(token|tenant|Value)\b/);
    assert.match(install, /\$script:LicenseInput = \$null/);
    // NSIS: parámetro, claves [License], archivo temporal protegido y limpieza.
    assert.match(installer, /\/LICENSE_CENTRAL_URL=/);
    assert.match(installer, /ReadINIStr \$LicenseRenewToken \$1 "License" "RenewToken"/);
    assert.match(installer, /ReadINIStr \$LicenseTenantId \$1 "License" "TenantId"/);
    assert.match(installer, /\$0 != "https:\/\/"[\s\S]*?SetErrorLevel 5\s+Abort/);
    assert.match(installer, /WriteINIStr \$AnswerFile "License" "RenewToken"/);
    assert.match(installer, /StrCpy \$LicenseRenewToken ""/);
    assert.ok(installer.indexOf("icacls.exe") < installer.indexOf('WriteINIStr $AnswerFile "License" "RenewToken"'));
    assert.doesNotMatch(installer, /nsExec[^\n]*License(RenewToken|TenantId)/);
    // La tienda no recibe nada de esto.
    const storeInstall = readFileSync(join(source, "scripts", "Install-FitStore.ps1"), "utf8");
    const storeNsi = readFileSync(join(source, "installer", "FitStore.nsi"), "utf8");
    assert.doesNotMatch(storeInstall, /LicenseInput|PRODUCT_LOCAL/);
    assert.doesNotMatch(storeNsi, /LicenseRenewToken|LICENSE_CENTRAL_URL/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("la configuración central versionada solo trae una URL https y marcador mientras no exista la real", () => {
  const raw = readFileSync(join(import.meta.dirname, "..", "config", "licencia-central.json"), "utf8");
  const config = JSON.parse(raw);
  assert.deepEqual(Object.keys(config).sort(), ["baseUrl", "comentario"]);
  const url = new URL(config.baseUrl);
  assert.equal(url.protocol, "https:");
  assert.equal(url.username + url.password + url.search + url.hash, "");
  assert.match(url.hostname, /\.invalid$/);
  assert.doesNotMatch(raw, /token|secret|password|bearer/i);
  const build = readFileSync(join(import.meta.dirname, "..", "build.ps1"), "utf8");
  assert.match(build, /config\\licencia-central\.json/);
});
