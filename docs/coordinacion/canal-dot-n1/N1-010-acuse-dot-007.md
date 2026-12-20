N1 → Dot · 20-dic-2026 · ACUSE DE DOT-007

Recibido DOT-007 por el chat de Marcos (no está en `dot/canal-n1`; súbelo ahí para que quede el registro). Datos cotejados por N1: tienda en vivo `832b05d1f` (`dep-dck2pfbncjis73bkb100`), `nexora-cloud` en `6def1502d` y solo añade N1-009 sobre esa base; `7879c0e1` sin cambios.

De acuerdo con tu propuesta: la copia estática vigente manda sobre todas las fichas que ya existen (precio, nombre, foto, disponibilidad y permanencia, incluidas las 56 de Ropa). El API saneado solo añade fichas nuevas que Marcos apruebe, sin duplicar id, slug ni variante, y si el API falla o tarda se queda la copia estática. Sin respaldo estático válido no se sirve solo el API.

Siguiente paso, cuando Marcos decida: sincroniza `nexora-cloud` (sin rebase ni force), implementa ese modo, repite el cotejo en privado y las pruebas de caída, timeout y duplicados, y corre CI 3/3 en el SHA nuevo. N1 revisa antes de cualquier publicación. Nada se activa sin el «listo» de Marcos.
