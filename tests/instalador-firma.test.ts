// Firma opcional del instalador de Windows: el paso solo usa secretos ESIGNER_*
// en su propio bloque, se ejecuta después de compilar y antes del SHA-256, y sin
// secretos el CI no falla. Sin firma válida con secretos presentes, sí falla.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const ci = read(".github/workflows/ci.yml");
const job = ci.slice(ci.indexOf("  windows-installer:"));
const stepStart = (name: string) => job.indexOf(`- name: ${name}`);

describe("firma opcional del instalador", () => {
  it("el orden es compilar, firmar y luego calcular el SHA-256 y subir", () => {
    const compile = stepStart("Compilar el instalador");
    const sign = stepStart("Firmar el instalador");
    const hash = stepStart("Calcular SHA-256 del instalador");
    const upload = job.indexOf("actions/upload-artifact");
    expect(compile).toBeGreaterThan(0);
    expect(sign).toBeGreaterThan(compile);
    expect(hash).toBeGreaterThan(sign);
    expect(upload).toBeGreaterThan(hash);
  });

  it("los secretos solo se leen en el paso de firma", () => {
    const sign = stepStart("Firmar el instalador");
    const hash = stepStart("Calcular SHA-256 del instalador");
    const signBlock = job.slice(sign, hash);
    const outside = job.slice(0, sign) + job.slice(hash);
    expect(signBlock).toContain("secrets.ESIGNER_USERNAME");
    expect(signBlock).toContain("secrets.ESIGNER_TOTP_SECRET");
    expect(outside).not.toMatch(/secrets\./);
  });

  it("sin secretos sale sin firmar y no falla; con secretos exige firma válida", () => {
    const signBlock = job.slice(
      stepStart("Firmar el instalador"),
      stepStart("Calcular SHA-256 del instalador"),
    );
    expect(signBlock).toContain("exit 0");
    expect(signBlock).toContain("Sin secretos ESIGNER_*");
    expect(signBlock).toContain("falta CodeSignTool");
    expect(signBlock).toContain("Get-AuthenticodeSignature");
    expect(signBlock).toContain("-ne 'Valid'");
  });

  it("el SHA-256 publicado se calcula con el .exe final", () => {
    const hashBlock = job.slice(
      stepStart("Calcular SHA-256 del instalador"),
      job.indexOf("actions/upload-artifact"),
    );
    expect(hashBlock).toContain("Get-FileHash");
    expect(hashBlock).toContain("sha256.txt");
  });

  it("la guía de firma nombra los secretos y no promete precios sin fuente", () => {
    const guia = read("docs/producto/FIRMA_INSTALADOR.md");
    for (const nombre of [
      "ESIGNER_USERNAME",
      "ESIGNER_PASSWORD",
      "ESIGNER_CREDENTIAL_ID",
      "ESIGNER_TOTP_SECRET",
      "CODESIGNTOOL_DIR",
    ])
      expect(guia).toContain(nombre);
    expect(guia).toContain("ssl.com");
  });

  it("el README ya no pide un .pfx en el repositorio", () => {
    const readme = read("instalador/README.md");
    expect(readme).not.toContain("WINDOWS_CERT_PFX_BASE64");
    expect(readme).toContain("FIRMA_INSTALADOR.md");
  });
});
