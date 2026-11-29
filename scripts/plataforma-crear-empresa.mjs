#!/usr/bin/env node
// Crea una empresa piloto por invitación (operador de la plataforma).
// El token se genera una vez: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" (64 caracteres o más).
// Uso: NEXORA_PLATFORM_URL=https://... NEXORA_PLATFORM_TOKEN=... \
//   node scripts/plataforma-crear-empresa.mjs --nombre "Tienda X" --codigo tienda-x \
//   --tipo retail --plan basico --dias 30 --admin "Ana Pérez" --correo ana@ejemplo.com
// Sin argumentos de empresa (--listar) muestra las empresas. Nunca imprime el token.
// Cobro manual (PC-23): --pago tienda-x --monto 2000 --metodo transferencia --ref "BHD 123" --meses 1
//   (o --anual en vez de --meses; métodos: transferencia, efectivo, tarjeta, mensajero).
//   El monto debe ser el del plan (mensualidad × meses; el año = 10 meses). Para reintentar
//   un pago sin duplicarlo, repite el comando con --operacion <id> (el que imprimió el error).
//   --pagos tienda-x muestra la bitácora de pagos de esa empresa.
// Paquete de IA ya pagado (solo suma al mes en curso): --paquete-ia tienda-x --tamano 100|300 --ref "Transferencia 123"
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  nombre: { type: "string" }, codigo: { type: "string" }, tipo: { type: "string", default: "general" },
  plan: { type: "string", default: "autoservicio" }, dias: { type: "string", default: "30" },
  admin: { type: "string" }, correo: { type: "string" }, listar: { type: "boolean", default: false },
  pago: { type: "string" }, monto: { type: "string" }, metodo: { type: "string" }, ref: { type: "string" },
  meses: { type: "string" }, anual: { type: "boolean", default: false }, pagos: { type: "string" },
  "paquete-ia": { type: "string" }, tamano: { type: "string" }, operacion: { type: "string" },
} });
const operationId = values.operacion ?? randomUUID();
const methods = { transferencia: "transfer", efectivo: "cash", tarjeta: "card_in_store", mensajero: "courier" };
const base = process.env.NEXORA_PLATFORM_URL?.trim().replace(/\/+$/, "");
const token = process.env.NEXORA_PLATFORM_TOKEN?.trim();
if (!base || !token) {
  console.error("Faltan NEXORA_PLATFORM_URL o NEXORA_PLATFORM_TOKEN en el entorno.");
  process.exit(2);
}
// Con segundo factor activo: NEXORA_PLATFORM_TOTP=<código de 6 dígitos vigente> (sirve para una sola ejecución).
const totp = process.env.NEXORA_PLATFORM_TOTP?.trim();
const headers = { Authorization: `Platform ${token}`, "Content-Type": "application/json", ...(totp ? { "x-platform-totp": totp } : {}) };
const pack = values["paquete-ia"];
const slugPath = (slug) => `${base}/api/platform/tenants/${encodeURIComponent(slug)}/payments`;
const response = pack
  ? await fetch(`${base}/api/platform/tenants/${encodeURIComponent(pack)}/ai-packs`, { method: "POST", headers,
    body: JSON.stringify({ size: Number(values.tamano), reference: values.ref }) })
  : values.pago
  ? await fetch(slugPath(values.pago), { method: "POST", headers, body: JSON.stringify({
    operationId, amount: Number(values.monto), method: methods[values.metodo] ?? values.metodo, reference: values.ref,
    ...(values.anual ? { year: true } : { months: Number(values.meses) }),
  }) })
  : values.pagos
    ? await fetch(slugPath(values.pagos), { headers })
    : values.listar
      ? await fetch(`${base}/api/platform/tenants`, { headers })
      : await fetch(`${base}/api/platform/tenants`, { method: "POST", headers, body: JSON.stringify({
        businessName: values.nombre, companyCode: values.codigo, businessType: values.tipo,
        plan: values.plan, trialDays: Number(values.dias), adminName: values.admin, adminEmail: values.correo,
      }) });
const body = await response.json().catch(() => ({}));
if (!response.ok) {
  console.error(`Error ${response.status}: ${body.message ?? "sin detalle"}`);
  if (values.pago) console.error(`Para reintentar este mismo pago sin duplicarlo: --operacion ${operationId}`);
  process.exit(1);
}
if (pack) console.log(`Paquete de ${body.questions} preguntas (RD$${body.priceDop}) acreditado a ${pack} para ${body.month}. Usadas ${body.usage.used} de ${body.usage.limit}.`);
else if (values.pago) console.log(`Pago registrado: ${body.tenant.slug} activa hasta ${body.tenant.paidUntil} (RD$${body.payment.amount}, ${body.payment.months} mes/es).`);
else if (values.pagos || values.listar) console.table(body);
else {
  console.log(`Empresa creada: ${body.slug} (plan ${body.plan}, prueba hasta ${body.trialEndsAt}).`);
  console.log("Envía este enlace a la administradora (vence en 7 días, un solo uso):");
  console.log(body.invitationUrl);
}
