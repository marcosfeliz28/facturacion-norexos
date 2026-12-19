import { readFileSync } from "node:fs";
import { reverseAuditoriaWeb } from "./auditoria-web-preservation";

type Edit = { before: string; after: string };
const edits = JSON.parse(
  readFileSync(
    "docs/auditoria-ui/PRODUCTO-POS-RECIBO_REVERSIBLE.json",
    "utf8",
  ),
) as Edit[];

export function reverseProductoPosRecibo(source: string) {
  source = reverseAuditoriaWeb(source, "POS");
  for (const edit of [...edits].reverse()) {
    const occurrences = source.split(edit.after).length - 1;
    if (occurrences !== 1) {
      throw new Error(
        `PRODUCTO-POS-RECIBO: se esperaba una coincidencia reversible y hubo ${occurrences}`,
      );
    }
    source = source.replace(edit.after, edit.before);
  }
  return source;
}
