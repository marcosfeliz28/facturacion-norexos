export function siteBase(siteUrl: string | undefined): string;
export function isIndexable(indexable: string | undefined, siteUrl: string | undefined): boolean;
export function robotsTxt(indexable: string | undefined, siteUrl: string | undefined): string;
export function robotsMeta(open: boolean): string;
export function sitemapXml(catalog: { updatedAt: string; items: { slug: string }[] }, siteUrl: string | undefined): string | null;
