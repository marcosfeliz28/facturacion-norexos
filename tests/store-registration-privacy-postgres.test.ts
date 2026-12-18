import { randomUUID } from "node:crypto";
import { it, expect } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";
import { resetAccountLimits } from "../apps/api/src/store-accounts";

it("pide el mismo consentimiento antes de consultar si existe el número", async () => {
  const flags = {
    STORE_ACCOUNTS_ENABLED: "true",
    ACCOUNTS_LOGIN_MODE: "phone",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
    PUBLIC_CATALOG_ORIGINS: "https://qa.invalid",
    STORE_PUBLIC_URL: "https://qa.invalid",
  };
  const prev = { ...process.env };
  Object.assign(process.env, flags);
  resetAccountLimits();
  const db = await startTiendaApp("nexora_registration_privacy");
  try {
    const password = randomUUID() + "aA9!";
    const register = (suffix: string, consent: boolean) =>
      db.http
        .post("/api/public/accounts/register")
        .set("Origin", "https://qa.invalid")
        .send({
          name: "Perfil de prueba",
          phone: "80955501" + suffix,
          password,
          consent,
        });
    const known = await register("45", true);
    expect(known.status).toBe(202);
    const fresh = await register("46", false);
    const duplicate = await register("45", false);
    expect(fresh.status).toBe(400);
    expect(duplicate.status).toBe(fresh.status);
    expect(duplicate.body.message).toBe(fresh.body.message);
    expect(await db.db.storeAccount.count()).toBe(1);
  } finally {
    await db.stop();
    resetAccountLimits();
    for (const k of Object.keys(flags)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
});

it("las funciones de tienda nacen apagadas y fidelidad no habilita el acceso por teléfono", async () => {
  const {
    storeAccountsEnabled,
    storeAccountPrivacyEnabled,
    storeQuotesEnabled,
  } = await import("../apps/api/src/loyalty");
  const keys = [
    "STORE_ACCOUNTS_ENABLED",
    "STORE_QUOTES_ENABLED",
    "STORE_ACCOUNT_PRIVACY_ENABLED",
    "STORE_QUOTES_RETENTION_ENABLED",
    "ACCOUNTS_LOGIN_MODE",
    "LOYALTY_ENABLED",
  ];
  const prev = { ...process.env };
  try {
    for (const k of keys) delete process.env[k];
    expect([
      storeAccountsEnabled(),
      storeQuotesEnabled(),
      storeAccountPrivacyEnabled(),
    ]).toEqual([false, false, false]);
    process.env.LOYALTY_ENABLED = "true";
    process.env.ACCOUNTS_LOGIN_MODE = "phone";
    expect(storeAccountsEnabled()).toBe(false);
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
});
