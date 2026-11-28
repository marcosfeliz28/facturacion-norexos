// QA 22-nov (Q7): carga de N cajas vendiendo a la vez durante D segundos, contra
// una API LOCAL y una base de PRUEBA desechable. Se niega a correr si la URL no
// es 127.0.0.1/localhost, o si la base de DATABASE_URL no es local (localhost,
// 127.0.0.1, ::1) Y llamada fitstore (candado en scripts/lib/candado-base.mjs) (no toca producción).
// Uso: node scripts/qa-carga-cajas.mjs [cajas=50] [segundos=300]
import { randomUUID } from "node:crypto";
import { enmascararUrl, validarUrlBase } from "./lib/candado-base.mjs";

const CAJAS = Number(process.argv[2] ?? 50);
const SEGUNDOS = Number(process.argv[3] ?? 300);
const API = process.env.QA_API_URL ?? "http://127.0.0.1:3001/api";
const DB_URL = process.env.DATABASE_URL ?? "";
const ADMIN = { email: "admin@fitstore.demo", password: process.env.SEED_DEMO_PASSWORD };
const SELLER_ROLE = "6a593abb-eb6e-463f-8304-ebddb1717112"; // rol «seller» del seed

if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API))
  throw new Error("Solo contra API local: " + API);
{
  // Candado: host local Y base «fitstore». Si no, sale sin conectar a nada.
  const candado = validarUrlBase(DB_URL);
  if (!candado.ok) {
    console.error(`ABORTADO (candado de base): ${candado.motivo}. URL: ${enmascararUrl(DB_URL) || "(vacía)"}`);
    process.exit(2);
  }
}
if (!ADMIN.password) throw new Error("Falta SEED_DEMO_PASSWORD");

// Cajeras: la clave del rol cajero son 6 números (política del rol seller).
const tempCaja = (i) => `4${String(i).padStart(3, "0")}57`;
const nuevaCaja = (i) => `8${String(i).padStart(3, "0")}29`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lat = [];
const errores = [];

async function call(method, path, token, body) {
  const t0 = performance.now();
  const res = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  lat.push(performance.now() - t0);
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json };
}

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
}

// 1) Admin y equipo aprobado (mismo flujo que tests/alertas-postgres.test.ts).
const login = await call("POST", "/auth/login", null, ADMIN);
if (login.status !== 201 && login.status !== 200) throw new Error("login admin: " + login.status);
const admin = login.body.accessToken;
const terminalId = randomUUID();
const terminalSecret = "qa-carga-" + randomUUID().replace(/-/g, "");
const reg = await call("POST", "/terminals/register", admin, { id: terminalId, name: "QA carga", secret: terminalSecret });
if (reg.body?.status === "pending") await call("POST", `/terminals/${terminalId}/approve`, admin, {});

// 2) Catálogo con variantes vendibles.
const prods = await call("GET", "/products?limit=200", admin);
const variantes = (Array.isArray(prods.body) ? prods.body : prods.body?.items ?? [])
  .flatMap((p) => (p.variants ?? []).map((v) => ({ id: v.id, price: Number(v.price), stock: Number(v.stock), unit: p.soldByUnit })))
  .filter((v) => v.price > 0 && v.stock >= 1);
if (!variantes.length) throw new Error("Sin variantes con precio y existencia: " + prods.status);

// Cliente de mostrador para las ventas de carga (la API exige cliente en estas ventas).
const clientes = await call("GET", "/customers", admin);
const lista = Array.isArray(clientes.body) ? clientes.body : clientes.body?.items ?? [];
let consumidor = lista.find((c) => /consumidor final/i.test(c.name))?.id;
if (!consumidor) {
  const nuevo = await call("POST", "/customers", admin, { name: "Consumidor final" });
  consumidor = nuevo.body?.id;
}
if (!consumidor) throw new Error("No hay cliente de mostrador: " + clientes.status);

// 3) Cajeras: un usuario por caja.
const cajeras = [];
for (let i = 1; i <= CAJAS; i++) {
  const pin = String(100000 + ((i * 7919) % 900000));
  const u = await call("POST", "/users", admin, {
    name: `Cajera QA ${i}`,
    username: `qa-caja-${i}-${terminalId.slice(0, 6)}`,
    pin,
    password: tempCaja(i),
    roleId: SELLER_ROLE,
  });
  if (u.status >= 400) { errores.push({ fase: "alta", i, status: u.status, msg: u.body?.message }); continue; }
  cajeras.push({ i, username: u.body.username ?? `qa-caja-${i}-${terminalId.slice(0, 6)}`, temp: tempCaja(i), password: nuevaCaja(i), token: null, session: null });
}
if (!cajeras.length) throw new Error("No se creó ninguna cajera: " + JSON.stringify(errores.slice(0, 2)));

// 4) Cada cajera entra desde el equipo aprobado y abre su caja.
for (const c of cajeras) {
  const term = { id: terminalId, secret: terminalSecret };
  // Alta con contraseña temporal: el primer ingreso exige cambiarla.
  const primero = await call("POST", "/auth/login", null, { login: c.username, password: c.temp, terminal: term });
  if (primero.body?.requiresPasswordChange) {
    const cambio = await call("POST", "/auth/change-password", null, { login: c.username, currentPassword: c.temp, newPassword: c.password, confirmPassword: c.password, terminal: term });
    if (cambio.status >= 400) { errores.push({ fase: "cambiar-clave", i: c.i, status: cambio.status, msg: cambio.body?.message }); continue; }
  }
  const l = await call("POST", "/auth/login", null, { login: c.username, password: c.password, terminal: term });
  if (l.status >= 400) { errores.push({ fase: "login", i: c.i, status: l.status, msg: l.body?.message }); continue; }
  c.token = l.body.accessToken;
  // El login no ata el equipo a la sesión: lo ata el registro del equipo con el token de la cajera.
  const vincula = await call("POST", "/terminals/register", c.token, { id: terminalId, name: "QA carga", secret: terminalSecret });
  if (vincula.status >= 400) { errores.push({ fase: "vincular-equipo", i: c.i, status: vincula.status, msg: vincula.body?.message }); continue; }
  const o = await call("POST", "/cash-sessions/open", c.token, { openingAmount: 0, registerId: terminalId });
  if (o.status >= 400) { errores.push({ fase: "abrir", i: c.i, status: o.status, msg: o.body?.message }); continue; }
  c.session = o.body.id ?? o.body.session?.id;
}
const listas = cajeras.filter((c) => c.session);
console.log(`cajas abiertas: ${listas.length} de ${CAJAS}`);

// 5) Carga: cada caja vende en bucle durante SEGUNDOS, todas a la vez.
const ventas = { ok: 0, rechazadas: 0, cobradoTotal: new Map() };
const fin = Date.now() + SEGUNDOS * 1000;
async function operar(c) {
  while (Date.now() < fin && variantes.length) {
    const v = variantes[Math.floor(Math.random() * variantes.length)];
    const qty = v.unit ? 1 : 1;
    const amount = Math.round(v.price * qty * 100) / 100;
    const r = await call("POST", "/sales", c.token, {
      offlineUuid: randomUUID(),
      cashSessionId: c.session,
      customerId: consumidor,
      items: [{ variantId: v.id, qty, discountPercent: 0 }],
      globalDiscount: 0,
      expectedTotal: amount,
      payments: [{ method: "cash", amount }],
    });
    if (r.status >= 400 && /lotes|Stock insuficiente/i.test(r.body?.message ?? "")) {
      // Variante con lotes agotados en esta base de prueba: se saca del catálogo de la carga.
      const k = variantes.indexOf(v);
      if (k >= 0) variantes.splice(k, 1);
    }
    if (r.status < 400) {
      ventas.ok++;
      ventas.cobradoTotal.set(c.session, (ventas.cobradoTotal.get(c.session) ?? 0) + amount);
    } else {
      ventas.rechazadas++;
      if (errores.length < 50) errores.push({ fase: "venta", i: c.i, status: r.status, msg: r.body?.message });
    }
  }
}
const t0 = Date.now();
await Promise.all(listas.map(operar));
const durMin = (Date.now() - t0) / 60000;

// 6) Cierre de cada caja con el efectivo que indica el cuadre y comprobación al centavo.
let cuadran = 0, noCuadran = 0, muestraCierre = null;
for (const c of listas) {
  const cu = await call("GET", `/cash-sessions/${c.session}/cuadre`, c.token);
  const esperado = Number(cu.body?.expected?.cash ?? cu.body?.expectedCash ?? cu.body?.cash?.expected ?? NaN);
  const cierre = await call("POST", `/cash-sessions/${c.session}/close`, c.token, {
    countedCash: Number.isFinite(esperado) ? esperado : (ventas.cobradoTotal.get(c.session) ?? 0),
    countedCard: 0,
    countedTransfer: 0,
    notes: "QA carga 22-nov",
  });
  const dif = cierre.body?.difference ?? cierre.body?.cash?.difference ?? cierre.body?.differenceCash;
  if (muestraCierre === null) muestraCierre = cierre.body;
  if (cierre.status < 400 && typeof dif === "number" && dif === 0) cuadran++;
  else { noCuadran++; if (errores.length < 80) errores.push({ fase: "cuadre", i: c.i, status: cierre.status, diferencia: dif ?? null, msg: cierre.body?.message ?? "sin campo de diferencia" }); }
  if (cierre.status >= 400 && errores.length < 80) errores.push({ fase: "cierre", i: c.i, status: cierre.status, msg: cierre.body?.message });
}

const resumen = {
  cajas: CAJAS,
  cajasAbiertas: listas.length,
  segundos: SEGUNDOS,
  duracionMin: Number(durMin.toFixed(2)),
  ventasOk: ventas.ok,
  ventasRechazadas: ventas.rechazadas,
  ventasPorMinuto: Number((ventas.ok / durMin).toFixed(1)),
  latenciaMs: { p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), n: lat.length },
  cierresCuadran: cuadran,
  cierresNoCuadran: noCuadran,
  claves_cierre: muestraCierre ? Object.keys(muestraCierre) : null,
  erroresMuestra: errores.slice(0, 15),
};
console.log(JSON.stringify(resumen, null, 2));
