import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  cloudEnvironment,
  isMigrationCommand,
} from "../deploy/render/with-cloud-env.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

// Estado real comprobado en Render el 10-oct-2026 (A3). Ver render.yaml.
const PLAN_FLOOR: Record<string, { cpu: number; memoryMb: number }> = {
  "nexora-pos-web": { cpu: 0.5, memoryMb: 512 },
  "nexora-pos-api": { cpu: 1, memoryMb: 2048 },
  "nexora-pos-db": { cpu: 0.5, memoryMb: 1024 },
};
// El disco de PostgreSQL en Render sólo puede crecer.
const DISK_FLOOR_GB = 5;

// Bloque de un recurso de primer nivel (servicio o base) de render.yaml.
function resourceBlock(blueprint: string, name: string) {
  const lines = blueprint.split("\n");
  const at = lines.findIndex(
    (line) => line === `    name: ${name}` || line === `  - name: ${name}`,
  );
  if (at < 0) return "";
  let start = at;
  while (!lines[start].startsWith("  - ")) start -= 1;
  let end = start + 1;
  while (
    end < lines.length &&
    !lines[end].startsWith("  - ") &&
    !/^\S/.test(lines[end])
  )
    end += 1;
  return lines.slice(start, end).join("\n");
}

function yamlField(block: string, key: string) {
  return block.match(new RegExp(`^ {4}${key}: "?([^"\\n]*)"?$`, "m"))?.[1];
}

function planViolations(blueprint: string) {
  const violations: string[] = [];
  for (const [name, floor] of Object.entries(PLAN_FLOOR)) {
    const block = resourceBlock(blueprint, name);
    const plan = yamlField(block, "plan");
    const match = plan?.match(/^(\d+(?:\.\d+)?)c-(\d+)(mb|gb|g)$/);
    if (!match) {
      violations.push(`${name}: plan ausente o con otra forma (${plan})`);
      continue;
    }
    const cpu = Number(match[1]);
    const memoryMb = Number(match[2]) * (match[3] === "mb" ? 1 : 1024);
    if (cpu < floor.cpu || memoryMb < floor.memoryMb)
      violations.push(
        `${name}: plan ${plan} menor que ${floor.cpu}c-${floor.memoryMb}mb`,
      );
    if (
      name !== "nexora-pos-db" &&
      !(Number(yamlField(block, "numInstances")) >= 1)
    )
      violations.push(`${name}: sin instancias`);
  }
  const disk = Number(
    yamlField(resourceBlock(blueprint, "nexora-pos-db"), "diskSizeGB"),
  );
  if (!(disk >= DISK_FLOOR_GB))
    violations.push(
      `nexora-pos-db: disco ${disk} GB menor que ${DISK_FLOOR_GB} GB`,
    );
  return violations;
}

describe("Render · aislamiento reproducible", () => {
  it("declara una sola entrada pública, API privada y PostgreSQL cerrado", () => {
    const blueprint = read("render.yaml");
    expect(blueprint.match(/^\s*- type: web$/gm)).toHaveLength(1);
    expect(blueprint.match(/^\s*- type: pserv$/gm)).toHaveLength(1);
    expect(blueprint).toContain("name: nexora-pos-web");
    expect(blueprint).toContain("name: nexora-pos-api");
    expect(blueprint).toContain("name: nexora-pos-db");
    expect(blueprint).toContain("ipAllowList: []");
    expect(blueprint).toContain("property: hostport");
    expect(blueprint).toContain("property: connectionString");
    expect(blueprint).toContain("envVarKey: RENDER_EXTERNAL_URL");
    expect(blueprint.match(/region: virginia/g)).toHaveLength(3);
    expect(blueprint).toContain('postgresMajorVersion: "17"');
    expect(blueprint.match(/autoDeployTrigger: off/g)).toHaveLength(2);
    expect(blueprint).toContain("healthCheckPath: /healthz");
  });

  // A3 (auditoría de infraestructura, 10-oct-2026): render.yaml debe
  // coincidir con lo que corre en Render. Si declarara planes menores, una
  // sincronización del Blueprint bajaría la API o la base (reinicio en horario
  // de tienda) e intentaría encoger el disco, que Render no permite. Los
  // mínimos de PLAN_FLOOR sólo se cambian a la vez que el plan real, nunca
  // para que pase la prueba. Subir un plan está permitido; bajarlo, no.
  it("no baja por accidente los planes ni el disco reales de Render", () => {
    const blueprint = read("render.yaml");
    expect(planViolations(blueprint)).toEqual([]);
    const database = resourceBlock(blueprint, "nexora-pos-db");
    expect(yamlField(database, "databaseName")).toBe("fitstore_bfjz");
    expect(yamlField(database, "storageAutoscalingEnabled")).toBe("false");
    // La regla queda escrita junto a los planes.
    expect(blueprint).toContain("PRIMERO aquí");
  });

  it("la comprobación de planes detecta una bajada o un disco menor", () => {
    const blueprint = read("render.yaml");
    const apiAt = blueprint.search(/^ {4}name: nexora-pos-api$/m);
    const downgradeApi =
      blueprint.slice(0, apiAt) +
      blueprint.slice(apiAt).replace(/plan: \S+/, "plan: 0.5c-512mb");
    expect(planViolations(downgradeApi)).toEqual([
      "nexora-pos-api: plan 0.5c-512mb menor que 1c-2048mb",
    ]);
    expect(
      planViolations(blueprint.replace(/diskSizeGB: \d+/, "diskSizeGB: 1")),
    ).toEqual(["nexora-pos-db: disco 1 GB menor que 5 GB"]);
    expect(
      planViolations(blueprint.replace("plan: 0.5c-1g", "plan: 0.1c-256mb")),
    ).toEqual(["nexora-pos-db: plan 0.1c-256mb menor que 0.5c-1024mb"]);
    expect(
      planViolations(blueprint.replace("plan: 1c-2g", "plan: 2c-4g")),
    ).toEqual([]);
  });

  it("aplica migraciones antes de publicar y no ejecuta seed ni db push", () => {
    const blueprint = read("render.yaml");
    const command = blueprint
      .split("\n")
      .find((line) => line.trimStart().startsWith("preDeployCommand:"));
    expect(command).toContain("with-cloud-env.mjs");
    expect(command).toContain("migrate deploy");
    expect(command).not.toMatch(/\b(seed|db push)\b/);
  });

  it("no incorpora credenciales literales en los archivos cloud", () => {
    const content = [
      read("render.yaml"),
      read("deploy/render/Dockerfile.api"),
      read("deploy/render/Dockerfile.web"),
      read("deploy/render/nginx.conf.template"),
      read("deploy/render/start-nginx.sh"),
      read("deploy/render/with-cloud-env.mjs"),
    ].join("\n");
    expect(content).not.toMatch(/postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/i);
    expect(content).not.toMatch(
      /(?:password|secret|api[_-]?key)\s*[:=]\s*["'][^"']+["']/i,
    );
    expect(content).toContain("generateValue: true");
  });
});

describe("Render · conexión de PostgreSQL", () => {
  it("añade TLS y UTC sin perder parámetros ni propagar la variable intermedia", () => {
    const env = cloudEnvironment({
      RENDER_DATABASE_URL:
        "postgresql://nexora:p%40ss@db.internal:5432/fitstore?application_name=pos",
      WEB_ORIGIN: "https://nexora.example",
    } as NodeJS.ProcessEnv);
    const parsed = new URL(env.DATABASE_URL!);
    expect(parsed.protocol).toBe("postgresql:");
    expect(parsed.hostname).toBe("db.internal");
    expect(parsed.searchParams.get("sslmode")).toBe("require");
    expect(parsed.searchParams.get("options")).toBe("-c TimeZone=UTC");
    expect(parsed.searchParams.get("application_name")).toBe("pos");
    expect(env.RENDER_DATABASE_URL).toBeUndefined();
    expect(env.WEB_ORIGIN).toBe("https://nexora.example");
  });

  // M4: Prisma calculaba el pool con los núcleos físicos del host (17
  // conexiones fijas en Render). La API usa un tope explícito.
  it("fija un tope de conexiones del pool, configurable y validado", () => {
    const base = {
      RENDER_DATABASE_URL: "postgresql://nexora:x@db.internal:5432/fitstore",
    } as NodeJS.ProcessEnv;
    const limit = (env: NodeJS.ProcessEnv) =>
      new URL(cloudEnvironment(env).DATABASE_URL!).searchParams.get(
        "connection_limit",
      );
    expect(limit(base)).toBe("10");
    expect(limit({ ...base, NEXORA_DB_CONNECTION_LIMIT: "6" })).toBe("6");
    expect(
      limit({
        RENDER_DATABASE_URL: base.RENDER_DATABASE_URL + "?connection_limit=4",
      }),
    ).toBe("4");
    for (const bad of ["0", "101", "5.5", "diez"])
      expect(() =>
        cloudEnvironment({ ...base, NEXORA_DB_CONNECTION_LIMIT: bad }),
      ).toThrow(/NEXORA_DB_CONNECTION_LIMIT/);
  });

  // M1: las migraciones de Render no esperan bloqueos ni corren sentencias
  // sin límite; se reconoce `migrate deploy` sin cambiar el preDeployCommand.
  it("las migraciones llevan lock_timeout y statement_timeout", () => {
    const blueprint = read("render.yaml");
    const command = blueprint
      .split("\n")
      .find((line) => line.trimStart().startsWith("preDeployCommand:"))!
      .replace(/^\s*preDeployCommand:\s*/, "")
      .split(/\s+/);
    expect(isMigrationCommand(command.slice(2))).toBe(true);
    expect(isMigrationCommand(["node", "apps/api/dist/main.js"])).toBe(false);
    expect(isMigrationCommand(["prisma", "migrate", "status"])).toBe(false);
    const render = {
      RENDER_DATABASE_URL: "postgresql://nexora:x@db.internal:5432/fitstore",
    } as NodeJS.ProcessEnv;
    const options = (env: NodeJS.ProcessEnv) =>
      new URL(
        cloudEnvironment(env, { migration: true }).DATABASE_URL!,
      ).searchParams.get("options");
    expect(options(render)).toBe(
      "-c TimeZone=UTC -c lock_timeout=5s -c statement_timeout=120s",
    );
    expect(
      options({
        ...render,
        NEXORA_MIGRATION_LOCK_TIMEOUT: "3s",
        NEXORA_MIGRATION_STATEMENT_TIMEOUT: "30min",
      }),
    ).toBe("-c TimeZone=UTC -c lock_timeout=3s -c statement_timeout=30min");
    // El preDeploy no recibe el tope de pool de la API (no lo necesita).
    expect(
      new URL(
        cloudEnvironment(render, { migration: true }).DATABASE_URL!,
      ).searchParams.has("connection_limit"),
    ).toBe(false);
    // También con DATABASE_URL local (CI, pruebas con Docker).
    expect(
      options({ DATABASE_URL: "postgresql://f:l@127.0.0.1:5434/fitstore" }),
    ).toBe("-c lock_timeout=5s -c statement_timeout=120s");
    for (const bad of ["5 s", "-1s", "5h", "1;DROP", "s"])
      expect(() =>
        cloudEnvironment(
          { ...render, NEXORA_MIGRATION_LOCK_TIMEOUT: bad },
          { migration: true },
        ),
      ).toThrow(/NEXORA_MIGRATION_LOCK_TIMEOUT/);
  });

  it("documenta cómo escribir migraciones seguras y no repite prefijos", () => {
    const guide = read("docs/MIGRACIONES_SEGURAS.md");
    for (const text of [
      "lock_timeout",
      "statement_timeout",
      "NEXORA_MIGRATION_STATEMENT_TIMEOUT",
      "migrate resolve --rolled-back",
      "CREATE INDEX CONCURRENTLY",
      "Ampliar y luego retirar",
    ])
      expect(guide).toContain(text);
    // M2: dos migraciones con el mismo prefijo se ordenan por el resto del
    // nombre y pueden aplicarse en otro orden en una base nueva. Sólo se
    // toleran los dos casos históricos ya aplicados en producción.
    const names = readdirSync(resolve(root, "apps/api/prisma/migrations"))
      .filter((name) => /^\d{12}_/.test(name))
      .sort();
    const prefixes = names.map((name) => name.slice(0, 12));
    const repeated = [
      ...new Set(prefixes.filter((p, i) => prefixes.indexOf(p) !== i)),
    ];
    // Igualar producto (19-nov): tres pares más, ya aplicados cada uno en su base
    // (GV en la tienda, el otro en el producto) y sobre tablas independientes.
    expect(repeated).toEqual(["202610170001", "202610190001", "202611010001", "202611040001", "202611050001"]);
  });

  it("respeta DATABASE_URL local cuando no está dentro de Render", () => {
    const local = "postgresql://fitstore:local@127.0.0.1:5434/fitstore";
    expect(cloudEnvironment({ DATABASE_URL: local }).DATABASE_URL).toBe(local);
  });

  it("rechaza conexiones ausentes, dañadas o de otro protocolo", () => {
    expect(() => cloudEnvironment({})).toThrow(/Falta la conexión/);
    expect(() =>
      cloudEnvironment({ RENDER_DATABASE_URL: "no-es-url" }),
    ).toThrow(/no es una URL válida/);
    expect(() =>
      cloudEnvironment({ RENDER_DATABASE_URL: "https://db.internal/base" }),
    ).toThrow(/no usa PostgreSQL/);
  });
});

describe("Render · operación inicial", () => {
  it("documenta el bootstrap real del administrador, no un modo inexistente", () => {
    const guide = read("docs/DEPLOY-RENDER.md");
    expect(guide).toContain("`ADMIN_MODE=bootstrap`");
    expect(guide).toContain(
      "node deploy/render/with-cloud-env.mjs node apps/api/node_modules/tsx/dist/cli.mjs apps/api/scripts/create-admin.ts",
    );
    expect(guide).not.toContain("ADMIN_MODE=create");
  });
});

describe("Operación · contingencia, monitoreo y restauración", () => {
  it("la contingencia nombra los ajustes reales y enlaza los procedimientos", () => {
    const plan = read("docs/CONTINGENCIA.md").replace(/\s+/g, " ");
    // La ruta del ajuste debe existir en la interfaz.
    expect(plan).toContain(
      "Configuración › Negocio y reglas › Editar configuración › «Permitir ventas sin conexión»",
    );
    expect(read("apps/web/src/Management.tsx")).toContain(
      "Permitir ventas sin conexión",
    );
    for (const link of [
      "MONITOREO.md",
      "RESTAURACION_RENDER.md",
      "INSTALADOR.md",
    ])
      expect(plan).toContain(`(${link})`);
    expect(plan).toContain("talonario");
    expect(plan).toContain("Sistema anterior");
  });

  it("el monitoreo vigila la salud profunda y la de la base cada minuto", () => {
    const guide = read("docs/MONITOREO.md");
    expect(guide).toContain("https://nexora-pos-web.onrender.com/api/health");
    expect(guide).toContain("https://nexora-pos-web.onrender.com/healthz/deep");
    // S-06 (fix-login): /api/health público sólo responde {"status":"ok"}
    // (503 si la base falla); ya no publica «database».
    expect(guide).toContain('`"status":"ok"`');
    expect(guide).not.toContain('"database":"ok"');
    expect(guide).toContain("**60 segundos**");
    expect(guide).toMatch(/Telegram/);
  });

  it("la restauración verifica la huella, es atómica y no pisa la base en uso", () => {
    const guide = read("docs/RESTAURACION_RENDER.md");
    expect(guide).toContain("sha256sum -c");
    expect(guide).toContain(
      "pg_restore --format=directory --single-transaction --exit-on-error --no-owner --no-privileges",
    );
    expect(guide).toContain("node scripts/restore.mjs");
    expect(guide).toContain("migrate status");
    expect(guide).toContain("RENDER_DATABASE_URL");
    expect(guide).toContain(
      "nunca se restaura encima de la base que está en uso",
    );
    expect(guide).toContain("(PRUEBA_RESTAURACION.md)");
    expect(read("docs/PRUEBA_RESTAURACION.md")).toContain(
      "Prueba real de respaldo y restauración",
    );
    const deploy = read("docs/DEPLOY-RENDER.md");
    for (const link of [
      "CONTINGENCIA.md",
      "MONITOREO.md",
      "RESTAURACION_RENDER.md",
      "MIGRACIONES_SEGURAS.md",
    ])
      expect(deploy).toContain(`(${link})`);
    expect(deploy).not.toContain("no se ha creado, comprado ni desplegado");
    expect(deploy).not.toContain("0.1c-256mb");
  });
});

describe("Respaldo cloud · tarea Windows", () => {
  it("se ejecuta como usuario limitado al iniciar sesión y diariamente, sin guardar claves", () => {
    const task = read("scripts/Register-NexoraCloudBackupTask.ps1");
    const runner = read("scripts/Invoke-NexoraCloudBackupTask.ps1");
    expect(task).toContain("SupportsShouldProcess = $true");
    expect(task).toContain("New-ScheduledTaskTrigger -AtLogOn");
    expect(task).toContain("New-ScheduledTaskTrigger -Daily");
    expect(task).toContain("-StartWhenAvailable");
    expect(task).toContain("-LogonType Interactive -RunLevel Limited");
    expect(task).toContain("configure list-profiles");
    expect(task).not.toMatch(
      /AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|SecretAccessKey/i,
    );
    expect(task).toContain("pull-cloud-backup.ps1");
    expect(runner).toContain("& $backupScript");
    expect(read("docs/RESPALDO_CLOUD_RENDER.md")).toContain(
      "Register-NexoraCloudBackupTask.ps1",
    );
  });
});

describe("Render · proxy público", () => {
  it("agrega cabeceras de seguridad sin bloquear PWA, cámara ni Sentry", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const headers = read("deploy/render/security-headers.conf");
    // G8: el DSN ya no está en el código; llega en VITE_SENTRY_DSN al
    // compilar. La CSP sólo autoriza Sentry si hay DSN (marcador que rellena
    // render-security-headers.sh al arrancar; ver la prueba siguiente).
    expect(read("deploy/render/Dockerfile.web")).toContain(
      "ARG VITE_SENTRY_DSN",
    );
    expect(read("render.yaml")).toContain("key: VITE_SENTRY_DSN");
    for (const name of [
      "Content-Security-Policy",
      "Strict-Transport-Security",
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
    ])
      expect(headers).toContain(name);
    expect(headers).toContain("worker-src 'self' blob:");
    expect(headers).toContain("camera=(self)");
    expect(headers).toContain("connect-src 'self'${NEXORA_CSP_SENTRY_SRC};");
    expect(headers).not.toMatch(/sentry\.io/i);
    expect(
      nginx.match(
        /include \/etc\/nginx\/snippets\/nexora-security-headers.conf;/g,
      ),
    ).toHaveLength(14);
    // HSTS cubre subdominios.
    expect(headers).toContain(
      'Strict-Transport-Security "max-age=31536000; includeSubDomains"',
    );
  });

  it.skipIf(process.platform === "win32")(
    "la CSP sólo incluye el host de Sentry cuando hay VITE_SENTRY_DSN",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "nexora-csp-"));
      const render = (dsn?: string) => {
        const target = join(dir, "headers.conf");
        const env: NodeJS.ProcessEnv = { PATH: process.env.PATH };
        if (dsn !== undefined) env.VITE_SENTRY_DSN = dsn;
        const result = spawnSync(
          "sh",
          [
            resolve(root, "deploy/render/render-security-headers.sh"),
            resolve(root, "deploy/render/security-headers.conf"),
            target,
          ],
          { env, encoding: "utf8" },
        );
        expect(result.status, result.stderr).toBe(0);
        const text = readFileSync(target, "utf8");
        expect(text).not.toContain("NEXORA_CSP_SENTRY_SRC");
        return {
          connect: text.match(/connect-src [^;]*;/)?.[0],
          stderr: result.stderr,
          lines: text.trim().split("\n").length,
        };
      };
      try {
        const expectedLines = read("deploy/render/security-headers.conf")
          .trim()
          .split("\n").length;
        // Por defecto (sin DSN o vacío): nada de Sentry.
        expect(render().connect).toBe("connect-src 'self';");
        expect(render("  ").connect).toBe("connect-src 'self';");
        // Con DSN: sólo el origen (sin clave ni proyecto).
        const on = render(
          "https://abc123@o4512218489683968.ingest.us.sentry.io/4512",
        );
        expect(on.connect).toBe(
          "connect-src 'self' https://o4512218489683968.ingest.us.sentry.io;",
        );
        expect(on.lines).toBe(expectedLines);
        // Un DSN inválido o que intente inyectar directivas no rompe el
        // arranque: se avisa y la CSP queda en 'self'.
        for (const bad of [
          "http://k@o1.ingest.sentry.io/1",
          'https://k@evil.example"; add_header X y/1',
          "no-es-un-dsn",
        ]) {
          const off = render(bad);
          expect(off.connect).toBe("connect-src 'self';");
          expect(off.stderr).toContain("VITE_SENTRY_DSN no tiene el formato");
          expect(off.lines).toBe(expectedLines);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("deja una sola fuente de cabeceras de seguridad también en /api", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const headers = read("deploy/render/security-headers.conf");
    // Las cabeceras que Helmet añade en la API se descartan (en /api/ y en
    // /api/events) para que no lleguen duplicadas ni contradictorias.
    for (const name of [
      "Content-Security-Policy",
      "Strict-Transport-Security",
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
    ])
      expect(nginx.split(`proxy_hide_header ${name};`)).toHaveLength(4);
    expect(nginx).toContain("location ^~ /api/ {");
    // A3: la exportación de la empresa tiene 900 s antes de que Nginx dé 504.
    const exportBlock = nginx.match(/location = \/api\/tenant\/export \{[^}]*\}/)?.[0] ?? "";
    expect(exportBlock).toContain("proxy_read_timeout 900s;");
    expect(exportBlock).toContain("proxy_pass http://nexora_api;");
    // /api conserva `no-referrer`, más estricto que lo que usa la web.
    expect(nginx).toContain('~^/api/ "no-referrer";');
    expect(headers).toContain(
      "add_header Referrer-Policy $nexora_referrer_policy always;",
    );
    expect(headers).toContain('add_header X-Frame-Options "DENY" always;');
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("object-src 'none'");
    expect(nginx).toContain("server_tokens off;");
  });

  it("responde 404 a dotfiles, mapas y archivos inexistentes sin romper la SPA", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const block = (head: string) => {
      const start = nginx.indexOf(head);
      expect(start, head).toBeGreaterThan(-1);
      return nginx.slice(start, nginx.indexOf("\n    }", start));
    };
    expect(block("location ~ /\\. {")).toContain("return 404;");
    expect(block("location ~* \\.map$ {")).toContain("return 404;");
    // Extensión desconocida: 404 y nunca el HTML de la SPA.
    expect(block("location ~ \\.[A-Za-z0-9]+$ {")).toContain(
      "try_files $uri =404;",
    );
    expect(block("location ~ ^/assets/ {")).toContain("try_files $uri =404;");
    // A3: sólo las rutas por pathname de la SPA reciben index.html (que sigue
    // sin caché); cualquier otra ruta es 404 con la página propia.
    expect(
      block(
        "location ~ ^/(registro|confirmar-correo|aceptar-invitacion|mcp/autorizar)/?$ {",
      ),
    ).toContain("rewrite ^ /index.html last;");
    expect(block("location / {")).toContain("try_files $uri $uri/index.html =404;");
    expect(nginx).toContain("error_page 404 /404.html;");
    const notFound = block("location = /404.html {");
    expect(notFound).toContain("internal;");
    expect(notFound).toContain(
      "include /etc/nginx/snippets/nexora-security-headers.conf;",
    );
    const page = read("apps/web/public/404.html");
    expect(page).toMatch(/Página no encontrada/);
    expect(page).toMatch(/Page not found/);
    expect(page).toMatch(/<a href="\/"/);
    expect(page).not.toMatch(/<script/i);
    // Las reglas de archivos van antes del fallback de la SPA.
    expect(nginx.indexOf("location ~ /\\. {")).toBeLessThan(
      nginx.indexOf("location / {"),
    );
  });

  it("sirve el manifest con su tipo y cachea inmutable sólo /assets con hash", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const block = (head: string) => {
      const start = nginx.indexOf(head);
      expect(start, head).toBeGreaterThan(-1);
      return nginx.slice(start, nginx.indexOf("\n    }", start));
    };
    const manifest = block("location = /manifest.webmanifest {");
    expect(manifest).toContain("types {}");
    expect(manifest).toContain("default_type application/manifest+json;");
    const assets = block("location ~ ^/assets/ {");
    expect(assets).toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable";',
    );
    // Sin `always`: un 404 de un hash viejo nunca queda cacheado como inmutable.
    expect(assets).not.toMatch(/Cache-Control[^;]*always/);
    // Los .txt (licencias.txt) llevan charset UTF-8 sin cambiar el resto:
    // misma caché y cabeceras que el bloque genérico y nada global.
    const txt = block("location ~* \\.(txt|md)$ {");
    const generic = block("location ~ \\.[A-Za-z0-9]+$ {");
    expect(txt).toContain("charset utf-8;");
    expect(txt).toContain("charset_types text/plain text/markdown;");
    expect(txt).toContain("text/markdown md;");
    for (const line of [
      'add_header Cache-Control "no-cache";',
      "include /etc/nginx/snippets/nexora-security-headers.conf;",
      "try_files $uri =404;",
    ]) {
      expect(txt).toContain(line);
      expect(generic).toContain(line);
    }
    expect(nginx.match(/^\s*charset\s/gm)).toHaveLength(1);
    // Va antes del bloque genérico (en Nginx gana la primera regex) y
    // después de las reglas de dotfiles y mapas.
    expect(nginx.indexOf("location ~* \\.(txt|md)$ {")).toBeLessThan(
      nginx.indexOf("location ~ \\.[A-Za-z0-9]+$ {"),
    );
    expect(nginx.indexOf("location ~ /\\. {")).toBeLessThan(
      nginx.indexOf("location ~* \\.(txt|md)$ {"),
    );
    // El service worker, el HTML y la config en runtime siguen sin caché.
    for (const file of ["sw.js", "index.html", "runtime-config.js"]) {
      const loc = block(`location = /${file} {`);
      expect(loc).toContain("no-cache, no-store, must-revalidate");
      expect(loc).not.toContain("immutable");
    }
  });

  it("actualiza el upstream de la API, conserva SSE sin buffering y separa la salud", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    // El upstream lo mantiene start-nginx.sh; ya no hay DNS propio de Nginx.
    expect(nginx).toContain(
      "include /etc/nginx/snippets/nexora-api-upstream.conf;",
    );
    expect(nginx).not.toMatch(/^\s*resolver\s/m);
    expect(nginx).not.toMatch(/\bresolve;/);
    expect(nginx).not.toContain("zone nexora_api");
    expect(nginx).not.toContain("${API_UPSTREAM}");
    expect(nginx).toContain("location = /api/events");
    expect(nginx).toContain("proxy_buffering off;");
    // /healthz es liveness de Nginx: nunca depende de la API.
    const healthz = nginx.match(/location = \/healthz \{[^}]*\}/)?.[0] ?? "";
    expect(healthz).toContain("return 204;");
    expect(healthz).not.toContain("auth_request");
    expect(healthz).not.toContain("proxy_pass");
    // /healthz/deep sí comprueba la API, sin exponer su cuerpo. Desde S-06
    // (auditoría 2026-10-10) consulta la preparación (API + base de datos),
    // porque /api/health público ya no detalla el estado de la base.
    const deep = nginx.match(/location = \/healthz\/deep \{[^}]*\}/)?.[0] ?? "";
    expect(deep).toContain("auth_request /_nexora_api_ready;");
    expect(deep).toContain("=503");
    expect(deep).not.toContain("return 204;");
    const ready = nginx.match(/location = \/_nexora_api_ready \{[^}]*\}/)?.[0];
    expect(ready).toContain("internal;");
    expect(ready).toContain("proxy_pass http://nexora_api/api/health/ready;");
    expect(ready).toContain("proxy_pass_request_body off;");
    expect(read("render.yaml")).toContain("healthCheckPath: /healthz\n");
  });

  // S-01/S-02/S-04 (auditoría de seguridad 2026-10-10): antes Nginx enviaba
  // siempre $remote_addr, que en Render es el proxy del borde y es la misma
  // para todos los clientes. Ahora acepta CF-Connecting-IP, que Cloudflare
  // fija, sólo desde la red del borde; la X-Forwarded-For del cliente sigue
  // sin usarse nunca. Las pruebas anteriores exigían ignorar
  // CF-Connecting-IP siempre; se sustituyen por estas, que además ejecutan
  // Nginx de verdad cuando está instalado.
  it("reemplaza X-Forwarded-For con la IP del cliente y sólo cree CF-Connecting-IP desde el borde", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const geo = nginx.match(
      /geo \$remote_addr \$nexora_trusted_edge \{([\s\S]*?)\n\}/,
    )?.[1];
    expect(geo).toContain("default 0;");
    expect(geo).toContain(
      "include /etc/nginx/snippets/nexora-trusted-edge.conf;",
    );
    // N-04: además del borde de Render, el último salto de X-Forwarded-For
    // (el que añade Render) debe ser una red publicada de Cloudflare.
    const cloudflare = nginx.match(
      /geo \$nexora_xff_last_hop \$nexora_cloudflare_peer \{([\s\S]*?)\n\}/,
    )?.[1];
    expect(cloudflare).toContain("default 0;");
    expect(cloudflare).toContain(
      "include /etc/nginx/snippets/nexora-cloudflare-ips.conf;",
    );
    const map = nginx.match(
      /map "\$nexora_trusted_edge\|\$nexora_cloudflare_peer\|\$http_cf_connecting_ip" \$nexora_client_ip \{([\s\S]*?)\n\}/,
    )?.[1];
    expect(map).toContain("default $remote_addr;");
    // Sólo con el borde de confianza Y Cloudflare (1|1|) y una sola IP con
    // forma válida.
    const guarded = map!.split("\n").filter((l) => l.includes("~"));
    expect(guarded).toHaveLength(2);
    for (const line of guarded)
      expect(line).toMatch(
        /"~\^1\\\|1\\\|\(\?<nexora_cf_ipv[46]>.*\)\$" \$nexora_cf_ipv[46];$/,
      );
    // X-Forwarded-For sólo se lee para su ÚLTIMO salto (y no se reenvía tal
    // cual); el resto de cabeceras de IP del cliente nunca se leen.
    expect(nginx.match(/\$http_x_forwarded_for/g)).toHaveLength(1);
    expect(nginx).toMatch(
      /map \$http_x_forwarded_for \$nexora_xff_last_hop \{\s+default "";\s+"~\(\?<nexora_last_hop>\[\^,\\s\]\+\)\\s\*\$" \$nexora_last_hop;/,
    );
    expect(nginx).not.toMatch(/\$http_(?:cf_ray|true_client_ip|x_real_ip)/);
    expect(nginx).not.toContain("$proxy_add_x_forwarded_for");
    expect(nginx).not.toContain("real_ip_header");
    expect(
      nginx.match(/proxy_set_header X-Forwarded-For \$nexora_client_ip;/g),
    ).toHaveLength(3);
    expect(
      nginx.match(/proxy_set_header X-Real-IP \$nexora_client_ip;/g),
    ).toHaveLength(3);
    // Las cabeceras del borde no llegan a la API.
    expect(nginx.match(/proxy_set_header CF-Connecting-IP "";/g)).toHaveLength(
      3,
    );
    expect(nginx.match(/proxy_set_header True-Client-IP "";/g)).toHaveLength(3);
    expect(nginx).toContain("proxy_set_header X-Forwarded-Proto https;");
    // El snippet se genera al arrancar y la imagen trae el generador.
    const entrypoint = read("deploy/render/start-nginx.sh");
    expect(entrypoint).toContain(
      "nexora-render-trusted-edge /etc/nginx/snippets/nexora-trusted-edge.conf \\\n  /etc/nginx/snippets/nexora-cloudflare-ips.conf",
    );
    expect(entrypoint.indexOf("nexora-render-trusted-edge")).toBeLessThan(
      entrypoint.indexOf("exec /docker-entrypoint.sh"),
    );
    expect(read("deploy/render/Dockerfile.web")).toContain(
      "COPY --chmod=755 deploy/render/render-trusted-edge.sh /usr/local/bin/nexora-render-trusted-edge",
    );
    expect(read("deploy/render/Dockerfile.web")).toContain(
      "COPY deploy/render/cloudflare-ips.txt /etc/nginx/nexora/cloudflare-ips.txt",
    );
  });

  // N-04: la lista de confianza es la mínima real. Del borde de Render sólo
  // 10.0.0.0/8 (su red privada) y, de Cloudflare, exactamente las redes
  // publicadas: ninguna privada, de loopback ni "todo Internet".
  it("las redes de confianza por defecto son mínimas y las de Cloudflare son públicas y están bien formadas", () => {
    const script = read("deploy/render/render-trusted-edge.sh");
    expect(script).toContain("NEXORA_TRUSTED_EDGE_CIDRS-10.0.0.0/8}");
    expect(script).not.toMatch(
      /172\.16\.0\.0|192\.168\.0\.0|100\.64\.0\.0|fc00::/,
    );
    const list = read("deploy/render/cloudflare-ips.txt")
      .split("\n")
      .filter((line) => line.trim() && !line.startsWith("#"));
    expect(list.length).toBeGreaterThanOrEqual(20);
    const cidr =
      /^(([0-9]{1,3}\.){3}[0-9]{1,3}\/[0-9]{1,2}|[0-9a-f:]+:[0-9a-f:]*\/[0-9]{1,3})$/;
    for (const net of list) {
      expect(net).toMatch(cidr);
      const [address, bits] = net.split("/");
      // Nada privado ni «cualquiera»: el prefijo no puede ser más ancho que /12
      // (IPv4) ni /29 (IPv6), y no puede empezar por una red reservada.
      expect(Number(bits)).toBeGreaterThanOrEqual(
        address.includes(":") ? 29 : 12,
      );
      expect(address).not.toMatch(
        /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|fc|fd|fe80|::)/i,
      );
    }
    // Las redes publicadas más conocidas siguen en la lista.
    for (const net of ["173.245.48.0/20", "104.16.0.0/13", "2606:4700::/32"])
      expect(list).toContain(net);
  });

  it.skipIf(process.platform === "win32")(
    "genera la lista del borde y la de Cloudflare sólo con redes válidas",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "nexora-edge-"));
      const target = join(dir, "edge.conf");
      const cfTarget = join(dir, "cloudflare.conf");
      const source = resolve(root, "deploy/render/cloudflare-ips.txt");
      const render = (
        value?: string,
        cloudflare?: string,
        withCloudflare = true,
      ) =>
        spawnSync(
          "sh",
          [
            resolve(root, "deploy/render/render-trusted-edge.sh"),
            target,
            ...(withCloudflare ? [cfTarget, source] : []),
          ],
          {
            env: {
              PATH: process.env.PATH,
              ...(value === undefined
                ? {}
                : { NEXORA_TRUSTED_EDGE_CIDRS: value }),
              ...(cloudflare === undefined
                ? {}
                : { NEXORA_CLOUDFLARE_CIDRS: cloudflare }),
            },
            encoding: "utf8",
          },
        );
      try {
        expect(render().status).toBe(0);
        // Sólo la red privada de Render, no todo el espacio privado (N-04).
        expect(readFileSync(target, "utf8")).toBe("10.0.0.0/8 1;\n");
        const published = readFileSync(source, "utf8")
          .split("\n")
          .filter((line) => line.trim() && !line.startsWith("#"));
        expect(readFileSync(cfTarget, "utf8")).toBe(
          published.map((net) => net + " 1;\n").join(""),
        );
        // Sin el destino de Cloudflare el script sigue sirviendo (uso viejo).
        expect(
          render("10.1.0.0/16, 2001:db8::/32", undefined, false).status,
        ).toBe(0);
        expect(readFileSync(target, "utf8")).toBe(
          "10.1.0.0/16 1;\n2001:db8::/32 1;\n",
        );
        expect(render("none").status).toBe(0);
        expect(readFileSync(target, "utf8")).toBe("");
        expect(render(undefined, "198.51.100.0/24,2001:db8::/32").status).toBe(
          0,
        );
        expect(readFileSync(cfTarget, "utf8")).toBe(
          "198.51.100.0/24 1;\n2001:db8::/32 1;\n",
        );
        expect(render(undefined, "any").status).toBe(0);
        expect(readFileSync(cfTarget, "utf8")).toBe("0.0.0.0/0 1;\n::/0 1;\n");
        // INF-01: octetos y prefijos se validan por valor, no sólo por forma.
        expect(
          render(
            "255.255.255.255/32,0.0.0.0/0,::1/128,fe80::1:2/64",
            undefined,
            false,
          ).status,
        ).toBe(0);
        expect(readFileSync(target, "utf8")).toBe(
          "255.255.255.255/32 1;\n0.0.0.0/0 1;\n::1/128 1;\nfe80::1:2/64 1;\n",
        );
        expect(render("none").status).toBe(0);
        for (const bad of [
          "10.0.0.0/8; return 200",
          "0.0.0.0",
          "evil",
          "999.999.999.999/8",
          "10.0.0.0/99",
          "10.0.0/8",
          "2001:db8::/129",
          "2001::db8::1/64",
          "12345::/16",
        ]) {
          const r = render(bad);
          expect(r.status).toBe(1);
          expect(r.stderr).toContain("NEXORA_TRUSTED_EDGE_CIDRS");
          // Se conserva el último snippet válido; nunca uno a medias.
          expect(readFileSync(target, "utf8")).toBe("");
          const c = render("none", bad);
          expect(c.status).toBe(1);
          expect(c.stderr).toContain("NEXORA_CLOUDFLARE_CIDRS");
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  const hasNginx =
    process.platform !== "win32" &&
    spawnSync("nginx", ["-v"], { encoding: "utf8" }).status === 0;
  it.skipIf(!hasNginx)(
    "Nginx real: la API recibe la IP de CF-Connecting-IP sólo desde el borde y nunca la X-Forwarded-For del cliente",
    async () => {
      const { createServer } = await import("node:http");
      const { writeFileSync, mkdirSync, existsSync, chmodSync } = await import(
        "node:fs"
      );
      const { spawn } = await import("node:child_process");
      const freePort = () =>
        new Promise<number>((done) => {
          const probe = createServer().listen(0, "127.0.0.1", () => {
            const { port } = probe.address() as { port: number };
            probe.close(() => done(port));
          });
        });
      // API simulada: devuelve las cabeceras que recibe.
      const api = createServer((req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(req.headers));
      });
      const apiPort = await freePort();
      await new Promise<void>((done) => api.listen(apiPort, "127.0.0.1", done));
      const webPort = await freePort();
      const dir = mkdtempSync(join(tmpdir(), "nexora-nginx-"));
      const snippets = join(dir, "snippets");
      mkdirSync(snippets);
      mkdirSync(join(dir, "html"));
      chmodSync(dir, 0o755); // el worker de Nginx (nobody si corre como root) lee html/
      mkdirSync(join(dir, "html", "venta"));
      writeFileSync(join(dir, "html", "index.html"), "SPA");
      writeFileSync(join(dir, "html", "404.html"), "NO ENCONTRADA");
      writeFileSync(join(dir, "html", "venta", "index.html"), "VENTA");
      writeFileSync(
        join(snippets, "nexora-api-upstream.conf"),
        `server 127.0.0.1:${apiPort};\n`,
      );
      writeFileSync(join(snippets, "nexora-security-headers.conf"), "");
      const site = read("deploy/render/nginx.conf.template")
        .replaceAll("/etc/nginx/snippets", snippets)
        .replace("${PORT}", String(webPort))
        .replace("/usr/share/nginx/html", join(dir, "html"));
      writeFileSync(join(dir, "site.conf"), site);
      writeFileSync(
        join(dir, "nginx.conf"),
        `worker_processes 1;\npid ${dir}/nginx.pid;\nerror_log ${dir}/error.log;\n` +
          `events { worker_connections 64; }\nhttp {\n access_log off;\n` +
          ["client_body", "proxy", "fastcgi", "uwsgi", "scgi"]
            .map((t) => ` ${t}_temp_path ${dir}/tmp_${t};`)
            .join("\n") +
          `\n include ${dir}/site.conf;\n}\n`,
      );
      const edge = (cidrs: string) =>
        spawnSync(
          "sh",
          [
            resolve(root, "deploy/render/render-trusted-edge.sh"),
            join(snippets, "nexora-trusted-edge.conf"),
            join(snippets, "nexora-cloudflare-ips.conf"),
            resolve(root, "deploy/render/cloudflare-ips.txt"),
          ],
          { env: { PATH: process.env.PATH, NEXORA_TRUSTED_EDGE_CIDRS: cidrs } },
        ).status;
      const start = () =>
        spawn(
          "nginx",
          [
            "-p",
            dir,
            "-e",
            join(dir, "error.log"),
            "-c",
            join(dir, "nginx.conf"),
            "-g",
            "daemon off;",
          ],
          { stdio: "ignore" },
        );
      const seen = async (headers: Record<string, string>) => {
        for (let i = 0; i < 50; i++) {
          try {
            const r = await fetch(`http://127.0.0.1:${webPort}/api/eco`, {
              headers,
            });
            return (await r.json()) as Record<string, string>;
          } catch {
            await new Promise((done) => setTimeout(done, 100));
          }
        }
        throw new Error(
          "Nginx no arrancó: " +
            (existsSync(join(dir, "error.log"))
              ? readFileSync(join(dir, "error.log"), "utf8")
              : ""),
        );
      };
      let proc = undefined as ReturnType<typeof spawn> | undefined;
      const stop = async () => {
        if (!proc || proc.exitCode !== null) return;
        const exited = new Promise((done) => proc!.once("exit", done));
        proc.kill("SIGTERM");
        await exited;
      };
      try {
        // Conexión desde el borde de confianza (127.0.0.1 en esta prueba) y
        // último salto de X-Forwarded-For de Cloudflare (lo que añade Render).
        const viaCloudflare = (
          extra: Record<string, string>,
          hop = "173.245.48.5",
        ) => ({
          "X-Forwarded-For": hop,
          ...extra,
        });
        expect(edge("127.0.0.1/32")).toBe(0);
        proc = start();
        const real = await seen(
          viaCloudflare({ "CF-Connecting-IP": "198.51.100.23" }),
        );
        expect(real["x-forwarded-for"]).toBe("198.51.100.23");
        expect(real["x-real-ip"]).toBe("198.51.100.23");
        expect(real["cf-connecting-ip"]).toBeUndefined();
        expect(real["true-client-ip"]).toBeUndefined();
        // A3: rutas de la SPA, portada estática y 404 propio.
        const page = async (path: string) => {
          const r = await fetch(`http://127.0.0.1:${webPort}${path}`);
          return [r.status, (await r.text()).trim()];
        };
        for (const path of [
          "/",
          "/index.html",
          "/registro",
          "/confirmar-correo",
          "/aceptar-invitacion/",
          "/mcp/autorizar?x=1",
        ])
          expect(await page(path), path).toEqual([200, "SPA"]);
        expect(await page("/venta/")).toEqual([200, "VENTA"]);
        for (const path of [
          "/no-existe",
          "/x.html",
          "/caja",
          "/venta/x.js",
          "/404.html",
          "/.env",
        ])
          expect(await page(path), path).toEqual([404, "NO ENCONTRADA"]);
        const v6 = await seen(
          viaCloudflare({ "CF-Connecting-IP": "2001:db8::7" }, "2606:4700::1"),
        );
        expect(v6["x-forwarded-for"]).toBe("2001:db8::7");
        // El cliente puede escribir lo que quiera antes; sólo cuenta el último
        // salto, que añade Render.
        const behind = await seen(
          viaCloudflare(
            { "CF-Connecting-IP": "198.51.100.24" },
            "203.0.113.99, 104.16.5.5",
          ),
        );
        expect(behind["x-forwarded-for"]).toBe("198.51.100.24");
        // N-04: llegar al origen sin pasar por Cloudflare. Aunque la conexión
        // venga del borde de Render, un último salto que no es de Cloudflare
        // (la IP del propio atacante, o un X-Forwarded-For con una IP de
        // Cloudflare escrita al principio) anula la cabecera.
        for (const hop of [
          "198.51.100.77",
          "173.245.48.5, 198.51.100.77",
          "2001:db8::99",
          "10.1.2.3",
          "evil",
        ])
          expect(
            (
              await seen(
                viaCloudflare({ "CF-Connecting-IP": "198.51.100.23" }, hop),
              )
            )["x-forwarded-for"],
            hop,
          ).toBe("127.0.0.1");
        // Sin X-Forwarded-For tampoco.
        expect(
          (await seen({ "CF-Connecting-IP": "198.51.100.23" }))[
            "x-forwarded-for"
          ],
        ).toBe("127.0.0.1");
        // X-Forwarded-For y True-Client-IP del navegador nunca se creen.
        const forged = await seen({
          "X-Forwarded-For": "203.0.113.99",
          "True-Client-IP": "203.0.113.98",
        });
        expect(forged["x-forwarded-for"]).toBe("127.0.0.1");
        // Una lista o un texto en CF-Connecting-IP no es una IP: se ignora.
        for (const value of [
          "198.51.100.1, 203.0.113.5",
          "evil;x",
          "1.2.3",
          "fe80::1%eth0",
        ])
          expect(
            (await seen(viaCloudflare({ "CF-Connecting-IP": value })))[
              "x-forwarded-for"
            ],
          ).toBe("127.0.0.1");
        await stop();
        // Si la conexión no viene del borde, CF-Connecting-IP no vale nada,
        // aunque el salto sea de Cloudflare.
        expect(edge("10.0.0.0/8")).toBe(0);
        proc = start();
        const outside = await seen(
          viaCloudflare({ "CF-Connecting-IP": "198.51.100.23" }),
        );
        expect(outside["x-forwarded-for"]).toBe("127.0.0.1");
      } finally {
        await stop();
        await new Promise((done) => api.close(done));
        rmSync(dir, { recursive: true, force: true });
      }
    },
    30000,
  );

  it("fija una versión de Nginx compatible y valida valores antes de sustituirlos", () => {
    const dockerfile = read("deploy/render/Dockerfile.web");
    const apiDockerfile = read("deploy/render/Dockerfile.api");
    expect(dockerfile).toContain("FROM node:24.21.0-bookworm-slim AS build");
    expect(
      apiDockerfile.match(/FROM node:24\.21\.0-bookworm-slim/g),
    ).toHaveLength(2);
    const entrypoint = read("deploy/render/start-nginx.sh");
    expect(dockerfile).toContain("FROM nginx:1.30.5-alpine3.24");
    expect(dockerfile).toContain(
      'NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|PORT)$"',
    );
    expect(dockerfile).toContain("apk add --no-cache musl-utils");
    expect(entrypoint).not.toContain("NGINX_RESOLVER");
    expect(entrypoint).toContain("API_UPSTREAM no tiene el formato");
    expect(entrypoint).toContain('getent hosts "$api_host"');
    // Bucle de refresco: resuelve con el sistema cada 10 s, reescribe el
    // upstream y recarga Nginx sólo si la IP cambió.
    expect(entrypoint).toContain("nexora-api-upstream.conf");
    expect(entrypoint).toContain("NEXORA_UPSTREAM_REFRESH_SECONDS:-10");
    expect(entrypoint).toContain('"$new_ip" != "$current_ip"');
    expect(entrypoint).toContain("nginx -s reload");
    expect(entrypoint).toContain('exec /docker-entrypoint.sh "$@"');
    // El snippet de cabeceras se genera al arrancar desde la plantilla.
    expect(dockerfile).toContain(
      "COPY deploy/render/security-headers.conf /etc/nginx/nexora/security-headers.conf.in",
    );
    expect(dockerfile).toContain(
      "deploy/render/render-security-headers.sh /usr/local/bin/nexora-render-security-headers",
    );
    expect(entrypoint).toContain(
      "nexora-render-security-headers /etc/nginx/nexora/security-headers.conf.in",
    );
    expect(entrypoint.indexOf("nexora-render-security-headers")).toBeLessThan(
      entrypoint.indexOf("exec /docker-entrypoint.sh"),
    );
  });

  // M5 (auditoría de infraestructura): si la API no resuelve al arrancar, la
  // web arranca igual con /api en 502 y reintenta; antes salía con error y
  // Render la dejaba en bucle de arranque fallido.
  it("la web arranca aunque la API no resuelva y /api responde 502 claro", () => {
    const entrypoint = read("deploy/render/start-nginx.sh");
    const startup = entrypoint.slice(
      entrypoint.indexOf("api_ip=$(resolve_api_ip)"),
      entrypoint.indexOf("exec /docker-entrypoint.sh"),
    );
    expect(startup).toContain("write_unavailable_upstream");
    expect(startup).not.toMatch(/if \[ -z "\$api_ip" \]; then[^]*?exit 1/);
    expect(entrypoint).toContain(
      "printf 'server 127.0.0.1:%s down;\\n' \"$api_port\"",
    );
    // Si el bucle de re-resolución muere, se detiene Nginx para que Render
    // reinicie la web (no queda con una IP vieja para siempre).
    expect(entrypoint).toContain("trap '");
    expect(entrypoint).toContain("kill -TERM $$");
    const nginx = read("deploy/render/nginx.conf.template");
    const api = nginx.slice(
      nginx.indexOf("location ^~ /api/ {"),
      nginx.indexOf("location = /sw.js {"),
    );
    expect(api).toContain("error_page 502 @nexora_api_unavailable;");
    expect(api).toContain("error_page 504 @nexora_api_timeout;");
    // El código se conserva (502/504): la PWA los trata como «sin conexión».
    expect(api).toMatch(
      /location @nexora_api_unavailable \{\s*default_type application\/json;\s*return 502 '\{"statusCode":502,"message":"[^']+"\}';/,
    );
    expect(api).toMatch(
      /location @nexora_api_timeout \{\s*default_type application\/json;\s*return 504 '/,
    );
    expect(api).not.toContain("proxy_intercept_errors");
  });

  it("las imágenes copian todos los archivos y herramientas que invocan", () => {
    const api = read("deploy/render/Dockerfile.api");
    const web = read("deploy/render/Dockerfile.web");
    const apiPackage = JSON.parse(read("apps/api/package.json"));
    const webPackage = JSON.parse(read("apps/web/package.json"));
    for (const source of [
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      ".npmrc",
      "tsconfig.base.json",
      "apps/api",
      "packages/shared",
      "deploy/render/with-cloud-env.mjs",
    ])
      expect(api).toContain(source);
    for (const source of [
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      ".npmrc",
      "tsconfig.base.json",
      "apps/web",
      "packages/shared",
      "packages/ui",
    ])
      expect(web).toContain(source);
    expect(apiPackage.devDependencies).toMatchObject({
      "@types/node": expect.any(String),
      prisma: "6.19.0",
      tsx: expect.any(String),
      typescript: "~5.9.3",
    });
    expect(webPackage.devDependencies).toMatchObject({
      "@types/node": expect.any(String),
      typescript: "~5.9.3",
      vite: expect.any(String),
    });
  });
});

describe("Render · compresión de la web", () => {
  it("comprime texto, JS, CSS, SVG y JSON de la API; no imágenes ni el flujo de eventos", () => {
    const nginx = read("deploy/render/nginx.conf.template");
    const server = nginx.slice(nginx.indexOf("server {"));
    const before = server.slice(0, server.indexOf("location "));
    // A nivel de servidor, antes de las ubicaciones: lo heredan todas.
    expect(before).toMatch(/^\s*gzip on;$/m);
    expect(before).toMatch(/^\s*gzip_vary on;$/m);
    expect(before).toMatch(/^\s*gzip_proxied any;$/m);
    expect(before).toMatch(/^\s*gzip_min_length \d+;$/m);
    const types = before.match(/^\s*gzip_types ([^;]+);$/m)?.[1].split(/\s+/);
    expect(types).toEqual(
      expect.arrayContaining([
        "text/css",
        "application/javascript",
        "text/javascript",
        "application/json",
        "application/manifest+json",
        "image/svg+xml",
      ]),
    );
    for (const compressed of [
      "image/png",
      "image/jpeg",
      "image/webp",
      "font/woff2",
      "text/event-stream",
    ])
      expect(types).not.toContain(compressed);
    // Comprimir el flujo SSE retendría los eventos en el búfer de gzip.
    const events = nginx.slice(
      nginx.indexOf("location = /api/events {"),
      nginx.indexOf("location ^~ /api/ {"),
    );
    expect(events).toContain("gzip off;");
    // La compresión no sustituye a las cabeceras de seguridad ni a la caché.
    expect(
      nginx.match(
        /include \/etc\/nginx\/snippets\/nexora-security-headers.conf;/g,
      )?.length,
    ).toBeGreaterThanOrEqual(10);
    expect(nginx).toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable";',
    );
  });
});

describe("Render · memoria de la API", () => {
  it("la imagen arranca un solo node con el montón acotado para 512 MB", () => {
    const api = read("deploy/render/Dockerfile.api");
    const cmd = api.match(/^CMD (\[.*\])$/m)?.[1];
    expect(cmd).toBeDefined();
    const argv = JSON.parse(cmd!);
    // node <opciones> with-cloud-env.mjs <script>: sin un segundo «node».
    expect(argv[0]).toBe("node");
    expect(argv.filter((a: string) => a === "node")).toHaveLength(1);
    expect(argv.slice(-2)).toEqual([
      "deploy/render/with-cloud-env.mjs",
      "apps/api/dist/main.js",
    ]);
    const heap = Number(
      argv
        .find((a: string) => a.startsWith("--max-old-space-size="))
        ?.split("=")[1],
    );
    expect(heap).toBeGreaterThanOrEqual(192);
    expect(heap).toBeLessThanOrEqual(320);
    // El pre-deploy sigue lanzando Prisma como proceso aparte (termina).
    expect(read("render.yaml")).toContain(
      "preDeployCommand: node deploy/render/with-cloud-env.mjs node apps/api/node_modules/prisma/build/index.js migrate deploy",
    );
  });

  it("carga el script en el mismo proceso, con el entorno cloud y las opciones de node", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexora-cloud-env-"));
    try {
      const script = join(dir, "probe.mjs");
      writeFileSync(
        script,
        `import v8 from "node:v8";
console.log(JSON.stringify({
  pid: process.pid,
  argv: process.argv.slice(1),
  render: "RENDER_DATABASE_URL" in process.env,
  sslmode: new URL(process.env.DATABASE_URL).searchParams.get("sslmode"),
  timezone: new URL(process.env.DATABASE_URL).searchParams.get("options"),
  keep: process.env.WEB_ORIGIN,
  heapMb: Math.round(v8.getHeapStatistics().heap_size_limit / 1048576),
}));`,
      );
      const result = spawnSync(
        process.execPath,
        [
          "--max-old-space-size=200",
          // heap_size_limit suma la generación joven (3 semiespacios): 16 MB
          // por omisión en Node 22, 64 MB en Node 24 (+192 MB). Se fija para
          // que el límite medido sea el mismo con cualquiera de los dos.
          "--max-semi-space-size=16",
          resolve(root, "deploy/render/with-cloud-env.mjs"),
          script,
          "uno",
          "dos",
        ],
        {
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            RENDER_DATABASE_URL:
              "postgresql://nexora:secreto@db.internal:5432/fitstore",
            WEB_ORIGIN: "https://nexora.example",
          },
        },
      );
      expect(result.status, result.stderr).toBe(0);
      const probe = JSON.parse(result.stdout.trim());
      // Mismo PID que el node lanzado: no hay proceso hijo.
      expect(probe.pid).toBe(result.pid);
      expect(probe.argv).toEqual([script, "uno", "dos"]);
      expect(probe.render).toBe(false);
      expect(probe.sslmode).toBe("require");
      expect(probe.timezone).toBe("-c TimeZone=UTC");
      expect(probe.keep).toBe("https://nexora.example");
      expect(probe.heapMb).toBeGreaterThanOrEqual(200);
      expect(probe.heapMb).toBeLessThan(300);
      // Un script que no existe falla con código 1 y sin la URL de la base.
      const missing = spawnSync(
        process.execPath,
        [resolve(root, "deploy/render/with-cloud-env.mjs"), join(dir, "x.js")],
        {
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            RENDER_DATABASE_URL:
              "postgresql://nexora:secreto@db.internal:5432/fitstore",
          },
        },
      );
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain("No se pudo iniciar");
      expect(missing.stderr).not.toContain("secreto");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("CI · cadena de suministro y despliegue protegido", () => {
  const workflows = readdirSync(resolve(root, ".github/workflows"))
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => `.github/workflows/${file}`);

  // N5 (auditoría 04 v2): QUERY_CANCELED (statement_timeout) no lo atrapa
  // `EXCEPTION WHEN OTHERS` y el plazo corre sobre todo el DO: las migraciones
  // nuevas fallan en voz alta en vez de prometer «nunca aborta».
  it("las migraciones nuevas no ocultan errores con EXCEPTION WHEN OTHERS", () => {
    const dir = resolve(root, "apps/api/prisma/migrations");
    const fresh = readdirSync(dir).filter(
      (name) => /^\d{12}_/.test(name) && name > "202610220101",
    );
    for (const name of fresh)
      expect(
        readFileSync(resolve(dir, name, "migration.sql"), "utf8"),
        name,
      ).not.toMatch(/EXCEPTION\s+WHEN\s+OTHERS/i);
  });

  // M10: una etiqueta móvil (@v4) puede reescribirse; un SHA, no.
  it("fija cada acción por SHA y limita el token a lectura", () => {
    expect(workflows.length).toBeGreaterThan(0);
    for (const path of workflows) {
      const text = read(path);
      const uses = [...text.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
      for (const [, ref, comment] of uses) {
        expect(ref, `${path}: ${ref}`).toMatch(
          /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/,
        );
        expect(comment, `${path}: ${ref} sin versión`).toMatch(/# v\d/);
      }
      expect(text, path).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text, path).not.toMatch(/contents: write|write-all/);
    }
    expect(read(".github/workflows/ci.yml")).toMatch(
      /image: postgres:17\.\d+@sha256:[0-9a-f]{64}/,
    );
    expect(read(".github/dependabot.yml")).toContain(
      "package-ecosystem: github-actions",
    );
  });

  // El CI entrega el instalador como artefacto: solo en empujes a las ramas
  // acordadas, 7 días, sin secretos ni firma.
  it("compila el instalador en Windows y lo sube 7 días, sin secretos", () => {
    const ci = read(".github/workflows/ci.yml");
    const job = ci.slice(ci.indexOf("  windows-installer:"));
    expect(job).toContain("instalador/build.ps1 -SinInstalarNSIS");
    expect(job).toContain(
      "github.event_name == 'push' && (github.ref == 'refs/heads/nexora-cloud' || github.ref == 'refs/heads/producto-nexora' || startsWith(github.ref, 'refs/heads/claude-pc/') || startsWith(github.ref, 'refs/heads/chatgpt-'))",
    );
    expect(job).toContain("retention-days: 7");
    expect(job).toContain(".exe.sha256.txt");
    expect(job).not.toMatch(/secrets\.|signtool/i);
  });

  // A4: el CI construye ambas imágenes (sin publicarlas) y las arranca como
  // en Render, terminando con post-deploy-check.mjs.
  it("construye las imágenes de Render y ejecuta la comprobación posterior", () => {
    const ci = read(".github/workflows/ci.yml");
    const job = ci.slice(ci.indexOf("  render-images:"));
    expect(job).toContain(
      "docker build -f deploy/render/Dockerfile.api -t nexora-pos-api:ci .",
    );
    expect(job).toContain(
      "docker build -f deploy/render/Dockerfile.web -t nexora-pos-web:ci .",
    );
    expect(job).toContain("bash deploy/render/ci-smoke.sh");
    // El producto se reconoce por su blueprint (ci.yml de producto-nexora).
    expect(job).toContain("render.producto.yaml");
    expect(job).toContain("bash scripts/producto-ci-smoke.sh");
    expect(ci).not.toMatch(/docker (push|login)|--push/);
    const smoke = read("deploy/render/ci-smoke.sh");
    // Usa la misma orden de migración que Render y la misma comprobación.
    expect(smoke).toContain("preDeployCommand:");
    expect(smoke).toContain("render.yaml");
    expect(smoke).toContain("node deploy/render/post-deploy-check.mjs");
    // N2/D-M9: también comprueba la base (índices, restricciones, disparador).
    expect(smoke).toContain("post-deploy-check.mjs --db-only");
    // ...y el script viaja en la imagen de la API para correrlo en su Shell.
    expect(read("deploy/render/Dockerfile.api")).toContain(
      "COPY deploy/render/post-deploy-check.mjs deploy/render/post-deploy-check.mjs",
    );
    // La web arranca antes que la API y debe responder igual.
    expect(smoke.indexOf('echo "2) La web arranca sin API"')).toBeLessThan(
      smoke.indexOf('echo "4) Arranca la API"'),
    );
    expect(smoke).toContain('"statusCode":502');
    // Comprobación manual tras desplegar, sin secretos en la orden.
    const post = read(".github/workflows/post-deploy-check.yml");
    expect(post).toContain("workflow_dispatch:");
    expect(post).toContain("NEXORA_WEB_URL: ${{ inputs.web_url }}");
    expect(post).not.toMatch(/run:.*\$\{\{/);
  });

  // Auditoría 04 N2/N3/N5: Prisma no imprime los NOTICE de las migraciones; la
  // documentación no puede mandar a buscarlos en el registro del pre-deploy.
  it("la documentación no afirma que los NOTICE se vean y explica las restricciones NOT VALID", () => {
    const deploy = read("docs/DEPLOY-RENDER.md");
    expect(deploy).not.toMatch(/aviso `PERF:[^`]*` en el registro/);
    expect(deploy).not.toMatch(/mostró un aviso `PERF:`/);
    expect(deploy).toContain("`prisma migrate deploy` **no imprime**");
    expect(deploy).toContain("post-deploy-check.mjs --db-only");
    expect(read("docs/INCENTIVOS.md")).not.toMatch(
      /`NOTICE` y el despliegue sigue/,
    );
    const safe = read("docs/MIGRACIONES_SEGURAS.md");
    expect(safe).toContain("constraint_not_validated");
    expect(safe).toContain("WHERE NOT convalidated");
    expect(safe).toMatch(/fuera de horario/);
    expect(safe).toContain("**no muestra los `RAISE NOTICE`**");
    // Cada migración nueva tiene un prefijo único y posterior a las aplicadas.
    const names = readdirSync(
      resolve(root, "apps/api/prisma/migrations"),
    ).filter((n) => /^\d/.test(n));
    const prefixes = names.map((n) => n.split("_")[0]);
    const last = names.sort().at(-1)!;
    expect(last >= "202610220001_validar_restricciones").toBe(true);
    expect(prefixes.filter((p) => p === "202610220001")).toHaveLength(1);
  });

  // Render no interpreta comillas en preDeployCommand (falló el primer
  // despliegue del producto con «sh -c '…'»): una sola orden simple.
  it("el preDeployCommand del producto es una orden sin comillas y su script viaja en la imagen", () => {
    const line = read("render.producto.yaml").match(
      /^ *preDeployCommand: *(.+)$/m,
    )![1]!;
    expect(line).not.toMatch(/['"&|;]/);
    expect(line).toBe("node deploy/render/producto-predeploy.mjs");
    expect(read("deploy/render/Dockerfile.api")).toContain(
      "COPY deploy/render/producto-predeploy.mjs deploy/render/producto-predeploy.mjs",
    );
    // Paso 0: el chequeo previo viaja en la imagen y corre antes de migrar.
    expect(read("deploy/render/Dockerfile.api")).toContain(
      "COPY deploy/render/producto-precheck.mjs deploy/render/producto-precheck.mjs",
    );
    const predeploy = read("deploy/render/producto-predeploy.mjs");
    expect(predeploy.indexOf("producto-precheck.mjs")).toBeGreaterThan(0);
    expect(predeploy.indexOf("producto-precheck.mjs")).toBeLessThan(
      predeploy.indexOf("producto-bootstrap.sql"),
    );
  });
});
