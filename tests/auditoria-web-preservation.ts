import { readFileSync } from "node:fs";

// Correcciones de la auditoría web del 18-dic-2026 (tests/auditoria-web.test.ts):
// carga diferida de imágenes, manejo de errores en botones y alertas
// optimistas. No son presentación, pero se registran aquí para que las pruebas
// de preservación sigan comprobando sus bases históricas byte por byte.
type File = "POS" | "Management" | "Tienda" | "Merchandise";
type Edit = { before: string; after: string };
const ledger = JSON.parse(
  readFileSync("tests/auditoria-web-18dic.ledger.json", "utf8"),
) as Record<File, Edit[]>;

export function reverseAuditoriaWeb(source: string, file: File) {
  for (const edit of [...ledger[file]].reverse()) {
    const occurrences = source.split(edit.after).length - 1;
    if (occurrences !== 1)
      throw new Error(
        `AUDITORIA-WEB ${file}: se esperaba una coincidencia reversible y hubo ${occurrences}`,
      );
    source = source.replace(edit.after, () => edit.before);
  }
  return source;
}
