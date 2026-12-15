import { describe, expect, it, vi } from "vitest";
import {
  OutboxMailer,
  ResendMailer,
  createMailer,
} from "../apps/api/src/mailer";

const msg = {
  to: "ana@correo.com",
  subject: "Hola",
  text: "Cuerpo",
  headers: { "List-Unsubscribe": "<https://x.test/baja>" },
};

describe("Mailer · outbox (por defecto)", () => {
  it("no envía nada y lo dice (delivers=false)", async () => {
    const f = vi.fn();
    const m = new OutboxMailer();
    expect(m.name).toBe("outbox");
    expect(m.delivers).toBe(false);
    await expect(m.send(msg)).rejects.toThrow(/outbox/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("Mailer · resend", () => {
  it("POST a la API de Resend con la clave del entorno, sin exponerla en el cuerpo", async () => {
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "re_123" }), { status: 200 }),
    );
    const m = new ResendMailer(
      "re_CLAVE_DE_PRUEBA",
      "Tienda <avisos@ejemplo.com>",
      f as any,
    );
    expect(m.delivers).toBe(true);
    const r = await m.send(msg);
    expect(r.id).toBe("re_123");
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_CLAVE_DE_PRUEBA");
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      from: "Tienda <avisos@ejemplo.com>",
      to: ["ana@correo.com"],
      subject: "Hola",
      text: "Cuerpo",
      headers: { "List-Unsubscribe": "<https://x.test/baja>" },
    });
    expect(String(init.body)).not.toContain("re_CLAVE");
  });
  it("un error HTTP lanza sin copiar el cuerpo de la respuesta ni el correo", async () => {
    const f = vi.fn(
      async () =>
        new Response('{"message":"ana@correo.com invalido"}', { status: 422 }),
    );
    const m = new ResendMailer("k", "a@b.com", f as any);
    const err = await m.send(msg).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(422);
    expect(String(err.message)).not.toContain("ana@correo.com");
  });
  it("429 y 5xx se marcan reintentables; 4xx no", async () => {
    const run = async (status: number) => {
      const m = new ResendMailer(
        "k",
        "a@b.com",
        (async () => new Response("{}", { status })) as any,
      );
      return (await m.send(msg).catch((e) => e)).retryable;
    };
    expect(await run(429)).toBe(true);
    expect(await run(503)).toBe(true);
    expect(await run(422)).toBe(false);
  });
  it("una caída de red es reintentable y no filtra el correo", async () => {
    const m = new ResendMailer("k", "a@b.com", (async () => {
      throw new TypeError("fetch failed ana@correo.com");
    }) as any);
    const err = await m.send(msg).catch((e) => e);
    expect(err.retryable).toBe(true);
    expect(String(err.message)).not.toContain("ana@correo.com");
  });
});

describe("createMailer", () => {
  it("outbox por defecto", () => {
    expect(createMailer({}).name).toBe("outbox");
    expect(createMailer({ STOCK_ALERT_MAILER: "outbox" }).name).toBe("outbox");
  });
  it("resend solo con clave y remitente; si falta algo, cae a outbox (nunca revienta)", () => {
    const f = vi.fn();
    const base = { STOCK_ALERT_MAILER: "resend" };
    expect(createMailer(base, f as any).name).toBe("outbox");
    expect(createMailer({ ...base, RESEND_API_KEY: "k" }, f as any).name).toBe(
      "outbox",
    );
    expect(
      createMailer({ ...base, STOCK_ALERT_FROM: "a@b.com" }, f as any).name,
    ).toBe("outbox");
    expect(
      createMailer(
        { ...base, RESEND_API_KEY: "k", STOCK_ALERT_FROM: "a@b.com" },
        f as any,
      ).name,
    ).toBe("resend");
  });
  it("en pruebas jamás se envía correo real: sin fetch inyectado, resend se rechaza", () => {
    const env = {
      STOCK_ALERT_MAILER: "resend",
      RESEND_API_KEY: "k",
      STOCK_ALERT_FROM: "a@b.com",
      NODE_ENV: "test",
    };
    expect(createMailer(env).name).toBe("outbox");
    expect(createMailer(env, vi.fn() as any).name).toBe("resend");
  });
  it("MAIL_PROVIDER=outbox (valor de .env.example) no anula STOCK_ALERT_MAILER=resend", () => {
    const f = vi.fn();
    const env = {
      MAIL_PROVIDER: "outbox",
      STOCK_ALERT_MAILER: "resend",
      RESEND_API_KEY: "k",
      STOCK_ALERT_FROM: "a@b.com",
    };
    expect(createMailer(env, f as any).name).toBe("resend");
    expect(
      createMailer(
        { MAIL_PROVIDER: "resend", RESEND_API_KEY: "k", MAIL_FROM: "a@b.com" },
        f as any,
      ).name,
    ).toBe("resend");
  });
  it("proveedor desconocido: outbox", () => {
    expect(createMailer({ STOCK_ALERT_MAILER: "smtp" }).name).toBe("outbox");
  });
});

it("mantiene el remitente verificado y dirige respuestas a una sola cuenta", async () => {
  for(const reply of ["respuestas@example.test", "a@example.test\r\nCc:extra@example.test"]) {
    let body;
    const sender=createMailer({MAIL_PROVIDER:"resend",MAIL_FROM:"avisos@example.test",RESEND_API_KEY:"test",MAIL_REPLY_TO:reply},async (_,init)=>{
      body=JSON.parse(String(init?.body));
      return Response.json({id:"test"});
    });
    await sender.send(msg);
    expect(body).toMatchObject({from:"avisos@example.test"});
    if(reply.includes("Cc")) expect(body).not.toHaveProperty("reply_to");
    else expect(body).toHaveProperty("reply_to",reply);
  }
});
