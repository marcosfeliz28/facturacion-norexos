// Marcas del catálogo. JS puro porque lo usan la tienda y scripts/create-spa-fallbacks.mjs.
// El sistema solo trae la marca en ~28 % de los productos (vacía o «Nexora» en el resto):
// si falta, se reconoce en el nombre con esta lista. Nunca se adivina: sin coincidencia no hay marca.

/** [marca visible, ...otras formas en que aparece]. Solo marcas vistas en el catálogo real. */
const MARCAS = [
  ["New Balance"], ["Nike", "Jordan"], ["Adidas"], ["Asics"], ["Ocloud"],
  ["Beauty Creations"], ["L'Oréal", "LOréal"], ["Maybelline"], ["NYX"], ["Too Faced"], ["Amave"], ["Huda Beauty"],
  ["Nabi"], ["Alikka"], ["Amuse"], ["Moira"], ["L.A. Girl"], ["L.A. Colors"], ["Ruby Rose", "Melu"], ["Ruby Kisses"], ["Sarias", "Sarias Cosmetics"],
  ["Atenea"], ["Ana Paula Marçal"], ["Até Embaixo"], ["Bruna Tavares"], ["Catharine Hill"], ["Fenty Beauty"], ["La Roche-Posay"],
  ["Moroccanoil"], ["Davines"], ["Misslyn"], ["Macrilan"], ["Day Makeup", "Pincel Day Makeup"], ["Charlotte Tilbury"], ["Kara Beauty"],
  ["Models Own"], ["Nathalia Capelo"], ["RMT"], ["Sun Bum"], ["Urban Decay"], ["Morphe"], ["Olaplex"], ["Redken"], ["Vizzela"],
  ["Revolution", "Makeup Revolution", "Revolution Haircare"], ["Anastasia Beverly Hills"], ["Hourglass"], ["Haus Labs"], ["Dior"], ["NARS"],
  ["MAC"], ["e.l.f."], ["EOS"], ["Sheglam"], ["Sol de Janeiro"], ["Tree Hut"], ["Kleancolor"], ["Maange"], ["P.Louise", "P. Louise"],
  ["Simply Bella"], ["Beauty Glazed"], ["AOA Studio"], ["Airspun"], ["Innersense"], ["Made by Mitchell"], ["Pears"], ["Nutrafol"], ["Vivai"],
  ["Génesis", "Línea Génesis"], ["Pro Performance", "Pro Performance Nutrition"],
  ["Isopure"], ["Muscle Milk"], ["Mutant"], ["Animal"], ["Cellucor", "C4"], ["Nutrex"], ["Dymatize"], ["MuscleMeds"], ["NOW"], ["BioSteel"],
  ["JYM Supplement Science"], ["Gorilla Mode"], ["Optimum Nutrition"], ["MuscleTech"],
];

const words = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (s) => words(s).replace(/ /g, "");
const FORMAS = MARCAS.flatMap(([marca, ...otras]) => [marca, ...otras].map((forma) => [words(forma), marca]))
  .sort((a, b) => b[0].length - a[0].length);
const POR_CLAVE = new Map(FORMAS.map(([forma, marca]) => [key(forma), marca]));

/** Marca visible del producto o "" si no se conoce. */
export function brandOf(p) {
  const raw = p.brand.trim();
  if (raw && !/nexora|^sin marca$/i.test(raw)) return POR_CLAVE.get(key(raw)) ?? raw;
  // Al inicio o al final de un tramo («Lipo-6 Black - Nutrex»): así «animal» en medio de una frase no cuenta.
  const parts = p.name.split(/\s+-\s*|\s*-\s+/).map(words);
  return FORMAS.find(([f]) => parts.some((t) => t === f || t.startsWith(f + " ") || t.endsWith(" " + f)))?.[1] ?? "";
}

export const brandSlug = (name) => words(name).replace(/ /g, "-");

/** Todas las marcas en orden alfabético, sin repetir por mayúsculas o acentos. */
export function brandIndex(items) {
  const found = new Map();
  for (const p of items) {
    const name = brandOf(p);
    const slug = brandSlug(name);
    if (!slug) continue;
    const entry = found.get(slug) ?? { name, slug, items: [] };
    entry.items.push(p);
    found.set(slug, entry);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}
