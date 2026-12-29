#!/usr/bin/env node
// Segundo factor (TOTP) del panel de plataforma. Sin dependencias.
//
//   node scripts/plataforma-totp.mjs                 genera un secreto NUEVO y su URI otpauth://
//   node scripts/plataforma-totp.mjs --cuenta "Marcos"   etiqueta del autenticador (por defecto "operador")
//   NEXORA_PLATFORM_TOTP_SECRET=... node scripts/plataforma-totp.mjs --codigo
//                                                    imprime el código vigente (para scripts o para probar)
//
// El secreto sale UNA vez por la terminal del operador: cópialo a Render
// (PLATFORM_TOTP_SECRET) y a su autenticador, y no lo pegues en chats, correos,
// tickets ni archivos del repositorio. El script no guarda nada en disco.
import { createHmac, randomBytes } from "node:crypto";
import { parseArgs } from "node:util";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const encode = (bytes) => {
  let bits = 0,
    value = 0,
    out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  return bits > 0 ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
};
const decode = (text) => {
  let bits = 0,
    value = 0;
  const out = [];
  for (const ch of text.replace(/[\s=]/g, "").toUpperCase()) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
};
const code = (secret, nowMs = Date.now()) => {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30000)));
  const mac = createHmac("sha1", secret).update(message).digest();
  const o = mac[mac.length - 1] & 0x0f;
  const n =
    ((mac[o] & 0x7f) << 24) |
    (mac[o + 1] << 16) |
    (mac[o + 2] << 8) |
    mac[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
};

const { values } = parseArgs({
  options: {
    cuenta: { type: "string", default: "operador" },
    codigo: { type: "boolean", default: false },
  },
});

if (values.codigo) {
  const secret = decode(process.env.NEXORA_PLATFORM_TOTP_SECRET ?? "");
  if (!secret || secret.length < 20) {
    console.error(
      "Falta NEXORA_PLATFORM_TOTP_SECRET en el entorno o no es un secreto base32 de 160 bits o más.",
    );
    process.exit(2);
  }
  console.log(code(secret));
} else {
  const secret = encode(randomBytes(20)); // 160 bits
  const label = encodeURIComponent(`Norexos plataforma:${values.cuenta}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("Norexos plataforma")}&algorithm=SHA1&digits=6&period=30`;
  console.log("Secreto TOTP nuevo (cópialo ahora; no se vuelve a mostrar):");
  console.log(`  PLATFORM_TOTP_SECRET=${secret}`);
  console.log(
    "URI para el autenticador (también sirve para generar un QR en tu equipo, nunca en un sitio web):",
  );
  console.log(`  ${uri}`);
  console.log("Siguiente paso: docs/producto/PLATAFORMA_SEGUNDO_FACTOR.md");
}
