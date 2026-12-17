// Contrato público v1 (docs/coordinacion/TIENDA_ONLINE.md). No añadir campos fuera del contrato.
export type Area = "maquillaje" | "suplementos" | "fajas-tenis" | "ropa";
export type Availability = "disponible" | "pocas" | "agotado";

export interface Variant {
  id: string;
  label: string;
  attributes: Record<string, string>;
  price: number; // RD$ con ITBIS incluido
  availability: Availability;
  /** Existencia vendible 0..99 (99 = «99+»). Solo la API en vivo la trae; el respaldo estático no. */
  quantity?: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  brand: string;
  description: string;
  area: Area;
  category: string;
  imageUrl: string | null;
  variants: Variant[];
}

export interface Catalog {
  updatedAt: string;
  items: Product[];
}

export const AREAS: readonly Area[] = ["maquillaje", "suplementos", "fajas-tenis", "ropa"];
export const AREA_LABEL: Record<Area, string> = {
  maquillaje: "Maquillaje",
  suplementos: "Suplementos",
  "fajas-tenis": "Fajas y tenis",
  ropa: "Ropa",
};
export const AVAILABILITY_LABEL: Record<Availability, string> = {
  disponible: "Disponible",
  pocas: "Pocas unidades",
  agotado: "Agotado",
};
