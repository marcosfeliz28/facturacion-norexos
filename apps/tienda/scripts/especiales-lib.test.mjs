import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LIMITES, construirEspeciales, tipoImagen, validarMeta } from "./especiales-lib.mjs";

const NOW = new Date("2026-12-10T15:00:00Z");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 2)]);

let dir, incoming, out, catalogPath;
const convertirOk = async (_src, dst) => writeFileSync(dst, Buffer.from("RIFFxxxxWEBPfake"));
const run = (extra = {}) => construirEspeciales({ incoming, out, catalogPath, now: NOW, convertir: convertirOk, ...extra });
const put = (name, data) => writeFileSync(join(incoming, name), typeof data === "string" ? data : data);
const meta = (o = {}) => JSON.stringify({ titulo: "Especial de Navidad", productos: ["labial-mate", "base-liquida"], ...o });
const salida = () => (existsSync(out) ? readdirSync(out).sort() : []);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "esp-test-"));
  incoming = join(dir, "incoming");
  out = join(dir, "public", "especiales");
  catalogPath = join(dir, "catalog.json");
  mkdirSync(incoming);
  writeFileSync(catalogPath, JSON.stringify({ updatedAt: "2026-11-29T00:00:00Z", items: [{ slug: "labial-mate" }, { slug: "base-liquida" }, { slug: "proteina-whey" }] }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("camino feliz", () => {
  it("convierte la foto, valida y escribe especiales.json sin precios", async () => {
    put("navidad-2026.jpg", JPG);
    put("navidad-2026.json", meta({ nota: "Edición de temporada", hasta: "2026-12-25" }));
    const r = await run();
    expect(r.ok).toBe(true);
    expect(salida()).toEqual(["especiales.json", "navidad-2026.webp"]);
    const json = JSON.parse(readFileSync(join(out, "especiales.json"), "utf8"));
    expect(json).toEqual({ especiales: [{ id: "navidad-2026", titulo: "Especial de Navidad", foto: "/especiales/navidad-2026.webp", productos: ["labial-mate", "base-liquida"], nota: "Edición de temporada", hasta: "2026-12-25" }] });
    expect(JSON.stringify(json)).not.toMatch(/precio|price/i);
  });
  it("pasa ancho máximo 1200 al conversor", async () => {
    put("a.png", PNG);
    put("a.json", meta());
    let visto;
    await run({ convertir: async (s, d, o) => { visto = o; await convertirOk(s, d); } });
    expect(visto.ancho).toBe(1200);
  });
  it("simulacro (--dry-run) valida sin escribir", async () => {
    put("a.jpg", JPG);
    put("a.json", meta());
    const r = await run({ dryRun: true });
    expect(r.ok).toBe(true);
    expect(r.especiales).toHaveLength(1);
    expect(salida()).toEqual([]);
  });
  it("cambiar solo la foto de un especial publicado conserva sus datos", async () => {
    put("a.jpg", JPG);
    put("a.json", meta());
    await run();
    rmSync(join(incoming, "a.json"));
    const r = await run();
    expect(r.ok).toBe(true);
    expect(r.especiales[0].titulo).toBe("Especial de Navidad");
  });
  it("--quitar borra el especial y su foto", async () => {
    put("a.jpg", JPG);
    put("a.json", meta());
    await run();
    rmSync(join(incoming, "a.jpg"));
    rmSync(join(incoming, "a.json"));
    const r = await run({ quitar: ["a"] });
    expect(r.ok).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "especiales.json"), "utf8")).especiales).toEqual([]);
    expect(salida()).toEqual(["especiales.json"]);
  });
  it("un campo extra (precio) puesto a mano en un especial ya publicado no se vuelve a escribir", async () => {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "especiales.json"), JSON.stringify({ especiales: [{ id: "viejo", titulo: "Viejo", foto: "/especiales/viejo.webp", productos: ["labial-mate"], precio: 1, descuento: 50 }] }));
    put("a.jpg", JPG); put("a.json", meta());
    expect((await run()).ok).toBe(true);
    const texto = readFileSync(join(out, "especiales.json"), "utf8");
    expect(texto).not.toMatch(/precio|descuento/);
    expect(JSON.parse(texto).especiales.map((e) => e.id)).toEqual(["viejo", "a"]);
  });
  it("avisa de vencidos y slugs desaparecidos ya publicados", async () => {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "especiales.json"), JSON.stringify({ especiales: [
      { id: "viejo", titulo: "Viejo", foto: "/especiales/viejo.webp", productos: ["labial-mate"], hasta: "2026-01-01" },
      { id: "roto", titulo: "Roto", foto: "/especiales/roto.webp", productos: ["ya-no-esta"] },
    ] }));
    const r = await run();
    expect(r.ok).toBe(true);
    expect(r.avisos.join("\n")).toMatch(/viejo.*vencido/);
    expect(r.avisos.join("\n")).toMatch(/ya-no-esta/);
  });
});

describe("falla con mensaje claro y NO escribe nada", () => {
  const sinEscribir = async (preparar, patron) => {
    preparar();
    const r = await run();
    expect(r.ok).toBe(false);
    expect(r.errores.join("\n")).toMatch(patron);
    expect(salida()).toEqual([]);
    return r;
  };
  it("slug que no existe en catalog.json", () => sinEscribir(() => { put("a.jpg", JPG); put("a.json", meta({ productos: ["labial-mate", "no-existe-123"] })); }, /no-existe-123.*no existe en catalog\.json/));
  it("foto sin productos (sin .json)", () => sinEscribir(() => put("a.jpg", JPG), /\[a\] la foto no tiene productos/));
  it("productos vacíos", () => sinEscribir(() => { put("a.jpg", JPG); put("a.json", meta({ productos: [] })); }, /no tiene productos/));
  it("datos sin foto", () => sinEscribir(() => put("a.json", meta()), /falta la foto/));
  it("campo de precio o descuento en los datos", async () => {
    await sinEscribir(() => { put("a.jpg", JPG); put("a.json", meta({ precio: 100 })); }, /NO llevan precios/);
  });
  it("foto original demasiado pesada", () => sinEscribir(() => { put("a.jpg", Buffer.concat([JPG, Buffer.alloc(LIMITES.maxOriginalBytes)])); put("a.json", meta()); }, /pesa .* MB; el máximo es 15 MB/));
  it("archivo que no es imagen aunque se llame .jpg", () => sinEscribir(() => { put("a.jpg", "hola"); put("a.json", meta()); }, /no es una imagen jpg, png o webp válida/));
  it("nombre que no sirve de id", () => sinEscribir(() => { put("Mi Foto.jpg", JPG); }, /id del especial/));
  it("tipo de archivo no admitido", () => sinEscribir(() => put("a.gif", "x"), /tipo de archivo no admitido/));
  it("dos fotos con el mismo id", () => sinEscribir(() => { put("a.jpg", JPG); put("a.png", PNG); put("a.json", meta()); }, /dos fotos con el mismo nombre/));
  it("«hasta» ya pasó o no es fecha real", async () => {
    await sinEscribir(() => { put("a.jpg", JPG); put("a.json", meta({ hasta: "2026-12-09" })); }, /ya pasó/);
    put("a.json", meta({ hasta: "2026-02-31" }));
    expect((await run()).errores.join()).toMatch(/fecha real/);
  });
  it("una foto buena no se escribe si otra falla", async () => {
    put("buena.jpg", JPG); put("buena.json", meta());
    put("mala.jpg", JPG); put("mala.json", meta({ productos: ["nope"] }));
    const r = await run();
    expect(r.ok).toBe(false);
    expect(salida()).toEqual([]);
  });
  it("el conversor falla (por ejemplo, sin ImageMagick)", async () => {
    put("a.jpg", JPG); put("a.json", meta());
    const r = await run({ convertir: async () => { throw new Error("no se encontró ImageMagick (magick ni convert)."); } });
    expect(r.ok).toBe(false);
    expect(r.errores.join()).toMatch(/ImageMagick/);
    expect(salida()).toEqual([]);
  });
  it("especiales.json existente roto no se pisa", async () => {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "especiales.json"), "{ roto");
    put("a.jpg", JPG); put("a.json", meta());
    const r = await run();
    expect(r.ok).toBe(false);
    expect(readFileSync(join(out, "especiales.json"), "utf8")).toBe("{ roto");
    expect(salida()).toEqual(["especiales.json"]);
  });
  it("catálogo inexistente", async () => {
    rmSync(catalogPath);
    put("a.jpg", JPG); put("a.json", meta());
    expect((await run()).errores.join()).toMatch(/no existe el catálogo/);
    expect(salida()).toEqual([]);
  });
  it("--quitar de un id que no existe", async () => {
    expect((await run({ quitar: ["fantasma"] })).errores.join()).toMatch(/no hay un especial «fantasma»/);
  });
});

describe("el webp convertido debe ser ligero", () => {
  it("rechaza y no escribe si no baja del límite con ninguna calidad", async () => {
    put("a.jpg", JPG); put("a.json", meta());
    const intentos = [];
    const r = await run({ convertir: async (_s, d, o) => { intentos.push(o.calidad); writeFileSync(d, Buffer.alloc(LIMITES.maxWebpBytes + 1)); } });
    expect(r.ok).toBe(false);
    expect(r.errores.join()).toMatch(/sigue pesando más de 400 KB/);
    expect(intentos).toEqual(LIMITES.calidades);
    expect(salida()).toEqual([]);
  });
  it("baja la calidad hasta que cabe", async () => {
    put("a.jpg", JPG); put("a.json", meta());
    const r = await run({ convertir: async (_s, d, o) => writeFileSync(d, Buffer.alloc(o.calidad > 70 ? LIMITES.maxWebpBytes + 1 : 1000)) });
    expect(r.ok).toBe(true);
  });
});

describe("validarMeta y tipoImagen", () => {
  const ctx = { slugsCatalogo: new Set(["x"]), hoy: "2026-12-10" };
  it("rechaza demasiados productos, slugs repetidos o con formato malo", () => {
    expect(validarMeta("a", { titulo: "t", productos: Array.from({ length: 13 }, () => "x") }, ctx).errores.join()).toMatch(/máximo 12/);
    expect(validarMeta("a", { titulo: "t", productos: ["x", "x"] }, ctx).errores.join()).toMatch(/repetido/);
    expect(validarMeta("a", { titulo: "t", productos: ["X Y"] }, ctx).errores.join()).toMatch(/slug inválido/);
  });
  it("rechaza campos desconocidos y título largo", () => {
    expect(validarMeta("a", { titulo: "t", productos: ["x"], color: "rojo" }, ctx).errores.join()).toMatch(/campo desconocido/);
    expect(validarMeta("a", { titulo: "t".repeat(81), productos: ["x"] }, ctx).errores.join()).toMatch(/pasa de 80/);
  });
  it("detecta el tipo real por los primeros bytes", () => {
    expect(tipoImagen(JPG)).toBe("jpg");
    expect(tipoImagen(PNG)).toBe("png");
    expect(tipoImagen(Buffer.from("RIFF1234WEBPVP8 "))).toBe("webp");
    expect(tipoImagen(Buffer.from("texto"))).toBeNull();
  });
});
