import type { Catalog } from "./types";

// Datos ficticios que cumplen el contrato v1. Se usan en desarrollo/pruebas.
const v = (id: string, label: string, attributes: Record<string, string>, price: number, availability: "disponible" | "pocas" | "agotado") => ({
  id, label, attributes, price, availability,
});

export const mockCatalog: Catalog = {
  updatedAt: "2026-11-25T12:00:00Z",
  items: [
    {
      id: "p-1", slug: "labial-mate", name: "Labial mate", brand: "Marca Ejemplo",
      description: "Labial mate de larga duración (dato de ejemplo).",
      area: "maquillaje", category: "Labios", imageUrl: null,
      variants: [
        v("v-1a", "Rosa", { tono: "Rosa" }, 650, "disponible"),
        v("v-1b", "Rojo", { tono: "Rojo" }, 650, "pocas"),
        v("v-1c", "Nude", { tono: "Nude" }, 650, "agotado"),
      ],
    },
    {
      id: "p-2", slug: "base-liquida", name: "Base líquida", brand: "Marca Ejemplo",
      description: "Base líquida cobertura media (dato de ejemplo).",
      area: "maquillaje", category: "Rostro", imageUrl: null,
      variants: [v("v-2a", "Beige", { tono: "Beige" }, 1200.5, "disponible")],
    },
    {
      id: "p-3", slug: "proteina-whey", name: "Proteína Whey", brand: "Marca Ejemplo",
      description: "Proteína de suero (dato de ejemplo).",
      area: "suplementos", category: "Proteínas", imageUrl: null,
      variants: [
        v("v-3a", "Chocolate 2 lb", { sabor: "Chocolate", tamaño: "2 lb" }, 2450, "disponible"),
        v("v-3b", "Vainilla 2 lb", { sabor: "Vainilla", tamaño: "2 lb" }, 2450, "pocas"),
        v("v-3c", "Fresa 5 lb", { sabor: "Fresa", tamaño: "5 lb" }, 4900, "agotado"),
      ],
    },
    {
      id: "p-4", slug: "creatina", name: "Creatina monohidratada", brand: "Marca Ejemplo",
      description: "Creatina en polvo (dato de ejemplo).",
      area: "suplementos", category: "Rendimiento", imageUrl: "https://example.com/creatina.jpg",
      variants: [v("v-4a", "300 g", { tamaño: "300 g" }, 1350, "disponible")],
    },
    {
      id: "p-5", slug: "faja-deportiva", name: "Faja deportiva", brand: "Marca Ejemplo",
      description: "Faja de compresión (dato de ejemplo).",
      area: "fajas-tenis", category: "Fajas", imageUrl: null,
      variants: [
        v("v-5a", "Talla M", { talla: "M" }, 1800, "disponible"),
        v("v-5b", "Talla L", { talla: "L" }, 1800, "disponible"),
      ],
    },
    {
      id: "p-6", slug: "tenis-running", name: "Tenis running", brand: "Marca Ejemplo",
      description: "Tenis para correr (dato de ejemplo).",
      area: "fajas-tenis", category: "Tenis", imageUrl: null,
      variants: [
        v("v-6a", "Talla 8", { talla: "8" }, 3500, "disponible"),
        v("v-6b", "Talla 9", { talla: "9" }, 3500, "agotado"),
      ],
    },
  ],
};
