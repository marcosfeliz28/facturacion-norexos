import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

const ventaDir = process.env.VENTA_FIXTURE_DIR ?? "apps/web/public/venta";
const html = readFileSync(`${ventaDir}/index.html`, "utf8");

const scriptTags = [
  ...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
];
const externalScripts = scriptTags.map(([, attrs]) => {
  const src = /\bsrc=["']([^"']+)["']/i.exec(attrs)?.[1];
  if (!src?.startsWith("/venta/")) return "";
  const path = `${ventaDir}/${src.slice("/venta/".length)}`;
  return existsSync(path) ? readFileSync(path, "utf8") : "";
});

const inlineCss = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
  .map((match) => match[1])
  .join("\n");
const linkedCss = [
  ...html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/gi),
]
  .map(([, href]) =>
    href.startsWith("/venta/")
      ? `${ventaDir}/${href.slice("/venta/".length)}`
      : "",
  )
  .filter((path) => path && existsSync(path))
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const css = `${inlineCss}\n${linkedCss}`;

function sectionMatching(pattern: RegExp): string {
  return (
    [...html.matchAll(/<section\b[\s\S]*?<\/section>/gi)].find((match) =>
      pattern.test(match[0]),
    )?.[0] ?? ""
  );
}

function pairedCopyCount(fragment: string): number {
  return (
    fragment.match(/<[^>]+\bdata-es="[^"]+"[^>]+\bdata-en="[^"]+"[^>]*>/gi) ??
    []
  ).length;
}

it("coloca las métricas debajo del tablero y evita el borde doble", () => {
  const metricRules = [...css.matchAll(/\.demo-metrics\s*\{([^}]*)\}/gis)];
  expect(metricRules.length).toBeGreaterThan(0);
  expect(metricRules[0][1]).toMatch(/position:\s*static\b/i);
  expect(css).toMatch(/\.demo-metrics\s*>\s*span\s*\{/i);
  expect(css).not.toMatch(/\.demo-metrics\s+span\s*\{/i);
});

it("muestra el WhatsApp flotante solo después de que el hero sale de la vista", () => {
  const floatingTag = (
    html.match(/<a\b[^>]*href=["']https:\/\/wa\.me\/[^>]*>/gi) ?? []
  ).find((tag) =>
    /class=["'][^"']*whatsapp[^"']*(?:float|flotante)|class=["'][^"']*(?:float|flotante)[^"']*whatsapp/i.test(
      tag,
    ),
  );

  expect(floatingTag, "falta el enlace flotante de WhatsApp").toBeDefined();
  const floatingClass =
    /class=["']([^"']*(?:whatsapp[^"']*(?:float|flotante)|(?:float|flotante)[^"']*whatsapp)[^"']*)["']/i
      .exec(floatingTag ?? "")?.[1]
      .split(/\s+/)
      .find((name) => /whatsapp/i.test(name));
  expect(
    floatingClass,
    "el enlace necesita una clase propia de WhatsApp",
  ).toBeTruthy();

  const escapedClass =
    floatingClass?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") ?? "";
  const hiddenRules = [
    ...css.matchAll(new RegExp(`\\.${escapedClass}\\s*\\{([^}]*)\\}`, "gis")),
  ];
  const visibleRules = [
    ...css.matchAll(
      new RegExp(
        `\\.${escapedClass}(?:\\.is-visible|\\.visible|\\[data-visible=["']true["']\\])\\s*\\{([^}]*)\\}`,
        "gis",
      ),
    ),
  ];
  const hiddenRule = hiddenRules.map((match) => match[1]).join("\n");
  const visibleRule = visibleRules.map((match) => match[1]).join("\n");
  expect(
    hiddenRule,
    "falta el estado inicial del WhatsApp flotante",
  ).toBeDefined();
  expect(hiddenRule).toMatch(/opacity:\s*0\b/i);
  expect(hiddenRule).toMatch(/visibility:\s*hidden\b/i);
  expect(hiddenRule).toMatch(/pointer-events:\s*none\b/i);
  expect(
    visibleRule,
    "falta el estado visible del WhatsApp flotante",
  ).toBeDefined();
  expect(visibleRule).toMatch(/opacity:\s*1\b/i);
  expect(visibleRule).toMatch(/visibility:\s*visible\b/i);
  expect(visibleRule).toMatch(/pointer-events:\s*auto\b/i);

  const controller = externalScripts.find((source) =>
    source.includes(floatingClass ?? "__missing__"),
  );
  expect(
    controller,
    "el comportamiento debe vivir en un script externo",
  ).toBeDefined();
  expect(controller).toMatch(/IntersectionObserver/);
  expect(controller).toMatch(/(?:\.hero|#inicio|\[data-hero\])/);

  const visibility = new Set<string>();
  const observerCallbacks: Array<
    (entries: Array<{ isIntersecting: boolean }>) => void
  > = [];
  const hero = {};
  const whatsapp = {
    classList: {
      toggle(name: string, enabled: boolean) {
        if (enabled) visibility.add(name);
        else visibility.delete(name);
      },
    },
  };
  class FakeIntersectionObserver {
    constructor(
      callback: (entries: Array<{ isIntersecting: boolean }>) => void,
    ) {
      observerCallbacks.push(callback);
    }
    observe() {}
    unobserve() {}
  }
  runInNewContext(controller ?? "", {
    document: {
      querySelector: (selector: string) =>
        selector.includes("hero") || selector === "#inicio" ? hero : whatsapp,
      querySelectorAll: () => [],
    },
    window: {
      matchMedia: () => ({ matches: true }),
      scrollY: 0,
      addEventListener() {},
    },
    IntersectionObserver: FakeIntersectionObserver,
  });
  expect(observerCallbacks).toHaveLength(1);
  observerCallbacks[0]([{ isIntersecting: true }]);
  expect(visibility.has("is-visible") || visibility.has("visible")).toBe(false);
  observerCallbacks[0]([{ isIntersecting: false }]);
  expect(visibility.has("is-visible") || visibility.has("visible")).toBe(true);
});

it("movimiento reducido apaga todas las animaciones premium", () => {
  const reducedMotion =
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*)\}\s*$/i.exec(
      css,
    )?.[1] ?? "";

  expect(reducedMotion).not.toBe("");
  expect(reducedMotion).toMatch(
    /(?:\*|html\s*\*)[^{}]*\{[^}]*animation(?:-duration)?:\s*(?:none|0(?:ms|s)?)\s*!important/i,
  );
  expect(reducedMotion).toMatch(
    /(?:\*|html\s*\*)[^{}]*\{[^}]*transition(?:-duration)?:\s*(?:none|0(?:ms|s)?)\s*!important/i,
  );
  expect(reducedMotion).toMatch(/scroll-behavior:\s*auto\s*!important/i);

  const animatedScripts = externalScripts.filter((source) =>
    /IntersectionObserver|requestAnimationFrame|\.animate\(/.test(source),
  );
  for (const source of animatedScripts) {
    expect(source).toMatch(
      /matchMedia\(["']\(prefers-reduced-motion:\s*reduce\)["']\)/,
    );
  }
});

it("ES y EN conservan tres pasos, cuatro planes y los paquetes de IA", () => {
  const howItWorks = sectionMatching(
    /(?:como-funciona|cómo funciona|how-it-works|how it works)/i,
  );
  expect(howItWorks, "falta la sección Cómo funciona / How it works").not.toBe(
    "",
  );
  const steps =
    howItWorks.match(
      /<article\b[^>]*class=["'][^"']*(?:journey|process|how)-step\b[\s\S]*?<\/article>/gi,
    ) ?? [];
  expect(steps, "Cómo funciona debe tener exactamente tres pasos").toHaveLength(
    3,
  );
  for (const step of steps) expect(pairedCopyCount(step)).toBeGreaterThan(0);

  const plans = sectionMatching(/class=["'][^"']*plans\b/i);
  expect(plans, "falta la sección de planes").not.toBe("");
  const planCards =
    plans.match(
      /<article\b[^>]*class=["'][^"']*plan-card\b[\s\S]*?<\/article>/gi,
    ) ?? [];
  expect(planCards).toHaveLength(4);
  for (const plan of planCards)
    expect(pairedCopyCount(plan)).toBeGreaterThan(0);

  const aiPacks = sectionMatching(
    /(?:paquetes[^<"]+(?:IA|AI)|(?:IA|AI)[^<"]+packs|extras-titulo)/i,
  );
  expect(aiPacks, "faltan los paquetes adicionales de IA / AI").not.toBe("");
  expect(
    aiPacks.match(/<article\b[\s\S]*?<\/article>/gi)?.length ?? 0,
  ).toBeGreaterThanOrEqual(2);
  expect(aiPacks).toMatch(
    /data-es="[^"]*(?:IA|inteligencia artificial)[^"]*"/i,
  );
  expect(aiPacks).toMatch(
    /data-en="[^"]*(?:AI|artificial intelligence)[^"]*"/i,
  );
});

it("no introduce scripts en línea", () => {
  expect(scriptTags.length).toBeGreaterThan(0);
  for (const [, attrs, body] of scriptTags) {
    expect(attrs).toMatch(/\bsrc=["'][^"']+["']/i);
    expect(body.trim()).toBe("");
  }
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
});

it("el dashboard móvil es nítido y WhatsApp no lo cubre", () => {
  const hero = sectionMatching(/class=["'][^"']*hero\b/i);
  expect(hero).not.toBe("");
  expect(hero, "el dashboard debe formar parte del hero").toMatch(
    /<(?:picture|img)\b[^>]*(?:dashboard|tablero)[\s\S]*?>/i,
  );
  expect(hero, "falta una fuente de alta densidad de 2880 px").toMatch(
    /\bsrcset=["'][^"']*\b2880w\b[^"']*["']/i,
  );
  expect(hero).toMatch(/\bsizes=["'][^"']+["']/i);
  expect(hero).not.toMatch(
    /whatsapp[^>]*(?:float|flotante)|(?:float|flotante)[^>]*whatsapp/i,
  );

  // El observador del primer test mantiene el CTA oculto y sin pointer-events
  // mientras este hero (y por tanto su dashboard móvil) sigue visible.
  expect(css).toMatch(
    /whatsapp[^,{]*(?:float|flotante)[^{]*\{[^}]*pointer-events:\s*none/is,
  );
});

it("no inventa testimonios, logos de clientes ni urgencia", () => {
  const withoutCode = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  expect(withoutCode).not.toMatch(
    /(?:id|class)=["'][^"']*(?:testimonial|testimonio|logo-wall|client-logos|customer-logos|trusted-by|logos-clientes)[^"']*["']/i,
  );
  expect(withoutCode).not.toMatch(
    /(?:testimonios?|lo que dicen nuestros clientes|clientes felices|casos? de éxito|testimonials?|what (?:our )?customers say|success stor(?:y|ies))/i,
  );
  expect(withoutCode).not.toMatch(
    /(?:oferta por tiempo limitado|solo por hoy|últimos? cupos?|quedan\s+\d+|date prisa|ahora o nunca|limited[- ]time offer|today only|only\s+\d+\s+(?:spots?|left)|hurry|act now|countdown)/i,
  );
});
