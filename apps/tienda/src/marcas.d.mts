import type { Product } from "./types";
export interface Brand { name: string; slug: string; items: Product[] }
export function brandOf(p: Pick<Product, "brand" | "name">): string;
export function brandSlug(name: string): string;
export function brandIndex(items: readonly Product[]): Brand[];
