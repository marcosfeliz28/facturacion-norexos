import {
  isFiveLbPresentation,
  isLoyaltyExcluded,
  LOYALTY_PROTEIN_WORDS,
  type LoyaltyExclusionRule,
  type LoyaltyProductInfo,
} from "@fitstore/shared";

// Lista para que Marcos revise qué productos deja fuera la regla de «proteína
// de 5 libras». Pura: recibe productos y devuelve tres grupos.
export type LoyaltyReport = {
  /** La regla los excluye: NO llevan el 10 %. */
  excluded: LoyaltyProductInfo[];
  /** Parecen proteína/ganador de masa de un tamaño cercano a 5 lb pero la regla NO los excluye: decidir. */
  review: { product: LoyaltyProductInfo; why: string }[];
  /** Proteínas sin tamaño reconocible en el texto: la regla no las excluye. */
  proteinWithoutSize: LoyaltyProductInfo[];
};

const plain = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const REVIEW_WORDS = ["gainer", "mass", "masa", "mutant", "serious"];

const sizesInPounds = (text: string) => {
  const out: number[] = [];
  for (const m of plain(text).matchAll(
    /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:lbs?|libras?)(?![a-z])/g,
  ))
    out.push(Number(m[1].replace(",", ".")));
  for (const m of plain(text).matchAll(
    /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*kgs?(?![a-z])/g,
  ))
    out.push(Number(m[1].replace(",", ".")) * 2.2046);
  return out;
};

export function loyaltyReport(
  products: LoyaltyProductInfo[],
  rule: LoyaltyExclusionRule = {},
): LoyaltyReport {
  const words = rule.proteinWords ?? LOYALTY_PROTEIN_WORDS;
  const report: LoyaltyReport = {
    excluded: [],
    review: [],
    proteinWithoutSize: [],
  };
  for (const product of products) {
    const text = [
      product.name,
      ...Object.values(product.attributes ?? {}).map(String),
    ].join(" ; ");
    const identity = plain(`${product.name} ${product.categoryName ?? ""}`);
    const protein = words.some((w) =>
      new RegExp(`(?<![a-z0-9])${plain(w)}(?![a-z0-9])`).test(identity),
    );
    if (isLoyaltyExcluded(product, rule)) {
      report.excluded.push(product);
      continue;
    }
    const sizes = sizesInPounds(text);
    const nearFive = sizes.filter((s) => s >= 4.5 && s <= 6.5);
    const gainer = REVIEW_WORDS.some((w) =>
      new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`).test(identity),
    );
    if (nearFive.length && (protein || gainer) && !isFiveLbPresentation(text))
      report.review.push({
        product,
        why: `${protein ? "proteína" : "ganador de masa"} de ${nearFive.map((s) => String(Math.round(s * 100) / 100)).join("/")} lb (no es exactamente 5 lb)`,
      });
    else if (gainer && !protein && isFiveLbPresentation(text))
      report.review.push({
        product,
        why: "ganador de masa de 5 lb (no es «proteína»: ¿se excluye?)",
      });
    else if (protein && !sizes.length && !isFiveLbPresentation(text))
      report.proteinWithoutSize.push(product);
  }
  return report;
}
