import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Database, Public } from "./common";
import { PUBLIC_STOREFRONT_PATH } from "./cors-origin";
import { captureApiException } from "./monitoring";
import { expiredQty } from "./inventory";
import { clientIp, ValidatedRateLimitStore } from "./rate-limit";
import {
  CACHE_CONTROL,
  CACHE_TTL_MS,
  GLOBAL_LOADS_PER_MIN_DEFAULT,
  MAX_PRODUCTS_DEFAULT,
  STALE_CACHE_CONTROL,
  STOREFRONT_ORIGINS,
  storefrontOn,
  textFilterOn,
} from "./public-catalog-config";
import {
  CatalogCacheError,
  PUBLIC_PRODUCT_SELECT,
  ReplyCache,
  cleanQuery,
  TtlCache,
  type LoadFailure,
  type TextFilterStats,
  etagMatches,
  filterItems,
  isPublicArea,
  limitKey,
  parseOrigins,
  queryTerms,
  termsKey,
  toPublicItem,
  uniqueSlugs,
  type PublicItem,
} from "./public-catalog-core";

// Falla de la base o de la conexión (o de la propia caché): se espera y se
// sirve el valor viejo. Cualquier otro error (TypeError por una fila rara,
// etc.) es un bug y no puede quedar disfrazado de 503 mudo.
const isInfraError = (e: unknown) => {
  const x = e as { name?: unknown; code?: unknown } | null;
  return (
    String(x?.name ?? "").startsWith("Prisma") ||
    x?.name === "CatalogCacheError" ||
    /^(P\d{4}|E[A-Z]{3,})$/.test(String(x?.code ?? ""))
  );
};

const positive = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};
export const PUBLIC_CATALOG_RATE_LIMIT = () =>
  positive(process.env.PUBLIC_CATALOG_RATE_LIMIT, 120);
// Tope de productos por consulta (B5) y TOPE GLOBAL de consultas a la base por
// minuto (M2). El tope global NO limita visitas: solo cuántas veces por minuto
// se permite ir a la base. Con la caché de 45 s y un solo vuelo lo normal es
// 1-2/min (hasta 6/min si la base falla); pasar el tope = se sigue sirviendo
// lo ya calculado y la base descansa.
export const PUBLIC_CATALOG_MAX_PRODUCTS = () =>
  positive(process.env.PUBLIC_CATALOG_MAX_PRODUCTS, MAX_PRODUCTS_DEFAULT);
export const PUBLIC_CATALOG_GLOBAL_RATE_LIMIT = () =>
  positive(
    process.env.PUBLIC_CATALOG_GLOBAL_RATE_LIMIT,
    GLOBAL_LOADS_PER_MIN_DEFAULT,
  );

/**
 * CORS de la ruta pública: solo la lista `PUBLIC_CATALOG_ORIGINS`. Va en el
 * guard (antes de cualquier error) para que 400/404/429/503 también lo lleven
 * y la tienda vea el error real, no «Failed to fetch».
 */
export const applyPublicCors = (req: Request, res: Response) => {
  // Vitrina (bf876a9e + www): solo GET/HEAD de los dos orígenes exactos.
  if (
    storefrontOn() &&
    PUBLIC_STOREFRONT_PATH.test(req.originalUrl ?? req.url)
  ) {
    res.removeHeader("Access-Control-Allow-Credentials");
    res.removeHeader("Access-Control-Allow-Origin");
    res.vary("Origin");
    const origin = String(req.headers.origin ?? "");
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      STOREFRONT_ORIGINS.includes(origin)
    ) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    }
    return;
  }
  // enableCors global (main.ts) pone credentials:true y su origen; la ruta
  // pública no usa cookies: se quitan y aquí se pone solo la lista propia.
  res.removeHeader("Access-Control-Allow-Credentials");
  res.removeHeader("Access-Control-Allow-Origin");
  const origin = String(req.headers.origin ?? "").replace(/\/+$/, "");
  if (
    origin &&
    parseOrigins(process.env.PUBLIC_CATALOG_ORIGINS).includes(origin)
  )
    res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
};

/** Límite por IP (X-Forwarded-For solo de `trustedProxies`, ver main.ts). */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly store = new ValidatedRateLimitStore();
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    applyPublicCors(req, http.getResponse<Response>());
    if (
      this.store.exceeds(
        "public-catalog",
        [limitKey(clientIp(req))],
        PUBLIC_CATALOG_RATE_LIMIT(),
      )
    )
      throw new HttpException("Demasiadas consultas. Espera un minuto.", 429);
    return true;
  }
}

// Contrato de vitrina (bf876a9e, endurecido en N1-023): objeto nuevo campo por
// campo. Sin quantity; «pocas» (1..3 unidades) sale como «disponible» para no
// insinuar cantidades; variantes sin precio > 0 no salen, ni la ficha sin ellas.
const storefrontItem = (item: PublicItem) => {
  const variants = item.variants
    .filter((v) => Number.isFinite(v.price) && v.price > 0)
    .map((v) => ({
      id: v.id,
      label: v.label,
      attributes: v.attributes,
      price: v.price,
      availability: v.availability === "agotado" ? "agotado" : "disponible",
    }));
  return variants.length
    ? {
        id: item.id,
        slug: item.slug,
        name: item.name,
        brand: item.brand,
        description: item.description,
        area: item.area,
        category: item.category,
        imageUrl: item.imageUrl,
        variants,
      }
    : null;
};

// Excepción a la regla 3 de seguridad-20 (rutas públicas): ver
// docs/auditoria/TIENDA_PUBLICA_EXCEPCION.md. Solo GET, solo lectura.
@Controller("public/catalog")
@UseGuards(PublicRateLimitGuard)
export class PublicCatalogController {
  // `replies` vive con el snapshot: al renovarse el catálogo se descarta solo.
  private readonly cache = new TtlCache<{
    updatedAt: string;
    items: PublicItem[];
    replies: ReplyCache;
  }>(
    CACHE_TTL_MS,
    Date.now,
    undefined,
    undefined,
    undefined,
    undefined,
    (e, info) => this.noteFailure(e, info),
  );
  private lastFilterLog = "0/0/0";
  private lastWarn = 0;
  private lastCapture = 0;
  private lastBugCapture = 0;
  private lastCapWarn = 0;
  private loadTimes: number[] = [];
  constructor(@Inject(Database) private readonly db: Database) {}

  // Señal de la falla de la base (antes se tragaba): una línea de log por
  // minuto, solo `name`/`code` (el `message` de Prisma copia datos de la
  // consulta), y a Sentry solo al empezar a servir el valor viejo o al
  // quedarse sin él, también a lo más una vez por minuto.
  private noteFailure(e: unknown, { first, tooOld }: LoadFailure) {
    const now = Date.now();
    const err = e as { name?: unknown; code?: unknown } | null;
    if (now - this.lastWarn >= 60_000) {
      this.lastWarn = now;
      console.warn(
        `[public-catalog] carga fallida name=${String(err?.name ?? "?").slice(0, 60)} code=${String(err?.code ?? "-").slice(0, 30)}${tooOld ? " sin-valor-servible" : ""}`,
      );
    }
    if (!isInfraError(e)) {
      if (now - this.lastBugCapture >= 60_000) {
        this.lastBugCapture = now;
        captureApiException(e, "api");
      }
    } else if ((first || tooOld) && now - this.lastCapture >= 60_000) {
      this.lastCapture = now;
      captureApiException(e, "api");
    }
  }

  /** Tope global de consultas a la base por minuto (la caché sigue sirviendo). */
  private takeLoadSlot() {
    const now = Date.now();
    this.loadTimes = this.loadTimes.filter((t) => now - t < 60_000);
    if (this.loadTimes.length >= PUBLIC_CATALOG_GLOBAL_RATE_LIMIT()) {
      if (now - this.lastCapWarn >= 60_000) {
        this.lastCapWarn = now;
        console.warn(
          "[public-catalog] tope global de consultas a la base alcanzado; se sirve lo ya calculado",
        );
      }
      return false;
    }
    this.loadTimes.push(now);
    return true;
  }

  private load() {
    return this.cache.get(async () => {
      // Sin cupo: la caché conserva y sirve el último valor (o 503 si no hay).
      if (!this.takeLoadSlot())
        throw new CatalogCacheError("tope global de consultas a la base");
      const take = PUBLIC_CATALOG_MAX_PRODUCTS();
      const rows = await this.db.product.findMany({
        take,
        where: {
          active: true,
          isKit: false,
          unit: { not: "servicio" },
          branchId: process.env.PUBLIC_CATALOG_BRANCH?.trim() || "main",
        },
        select: PUBLIC_PRODUCT_SELECT,
        orderBy: { name: "asc" },
      });
      if (rows.length >= take)
        console.warn(
          `[public-catalog] se alcanzó el tope de ${take} productos (PUBLIC_CATALOG_MAX_PRODUCTS); el catálogo público puede estar incompleto`,
        );
      const unsellable = (
        lots: Parameters<typeof expiredQty>[0],
        category: { requiresExpiry: boolean },
      ) => Number(expiredQty(lots, category));
      const stats: TextFilterStats = {
        excluded: 0,
        noDescription: 0,
        noAttribute: 0,
      };
      const items = uniqueSlugs(
        rows
          .map((r) => toPublicItem(r as any, unsellable, stats))
          .filter((i): i is PublicItem => !!i),
      );
      // Una línea, sin copiar textos; solo cuando el conteo cambia.
      const sig = `${stats.excluded}/${stats.noDescription}/${stats.noAttribute}`;
      if (sig !== this.lastFilterLog) {
        this.lastFilterLog = sig;
        if (sig !== "0/0/0")
          console.info(
            `[public-catalog] ${stats.excluded} productos excluidos por texto interno (${stats.noDescription} descripciones y ${stats.noAttribute} atributos omitidos)`,
          );
      }
      return {
        updatedAt: new Date().toISOString(),
        replies: new ReplyCache(200),
        items,
      };
    });
  }

  private reply(
    req: Request,
    res: Response,
    replies: ReplyCache,
    key: string,
    body: () => unknown,
  ) {
    const { text, etag } =
      replies.get(key) ?? replies.set(key, JSON.stringify(body()));
    res.setHeader(
      "Cache-Control",
      this.cache.stale ? STALE_CACHE_CONTROL : CACHE_CONTROL,
    );
    res.setHeader("ETag", etag);
    if (etagMatches(req.headers["if-none-match"], etag))
      return res.status(304).end();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(200).send(text);
  }

  private async data() {
    try {
      return await this.load();
    } catch {
      // Sin detalles internos: ni mensaje de Prisma ni nombres de tablas.
      throw new ServiceUnavailableException("Catálogo no disponible.");
    }
  }

  @Public()
  @Get()
  async list(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.listReply(query, req, res, false);
  }

  // Antes de «:slug» (los slugs de producto siempre llevan sufijo del id).
  @Public()
  @Get("storefront")
  async storefront(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    // Apagada: igual que hoy, «storefront» no es ninguna ficha.
    if (!storefrontOn()) throw new NotFoundException("Producto no encontrado.");
    // Sin el filtro de textos internos no se sirve a la tienda.
    if (!textFilterOn())
      throw new ServiceUnavailableException("Catálogo no disponible.");
    return this.listReply(query, req, res, true);
  }

  private async listReply(
    query: Record<string, unknown>,
    req: Request,
    res: Response,
    storefront: boolean,
  ) {
    const area = typeof query.area === "string" ? query.area : undefined;
    if (area && !isPublicArea(area))
      throw new HttpException("Área no válida.", 400);
    const q =
      typeof query.q === "string"
        ? cleanQuery(query.q.slice(0, 100))
        : undefined;
    const terms = q ? queryTerms(q) : [];
    const key = termsKey(terms);
    const { updatedAt, items, replies } = await this.data();
    const cacheKey = `${storefront ? "sf" : "l"}|${area ?? ""}|${key}`;
    return this.reply(req, res, replies, cacheKey, () => {
      const filtered = filterItems(items, area, terms);
      return {
        updatedAt,
        items: storefront
          ? filtered.map(storefrontItem).filter((i) => i !== null)
          : filtered,
      };
    });
  }

  @Public()
  @Get(":slug")
  async one(
    @Param("slug") slug: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { items, replies } = await this.data();
    const item = items.find((i) => i.slug === slug);
    if (!item) throw new NotFoundException("Producto no encontrado.");
    return this.reply(req, res, replies, `p|${slug}`, () => item);
  }
}
