// La ganancia bruta del tablero es el total cobrado (que siempre incluye el
// ITBIS) menos el costo. Eso no cambia si los precios se cargan con o sin
// ITBIS, así que el rótulo dice «con ITBIS» en ambos casos. Antes, con
// taxIncluded=false decía «sin ITBIS» sobre la misma cifra con ITBIS.
export function grossProfitLabel(_taxIncluded: boolean, language: "es" | "en") {
  if (language === "en") return "Gross profit (tax included)";
  return "Ganancia bruta (con ITBIS)";
}
