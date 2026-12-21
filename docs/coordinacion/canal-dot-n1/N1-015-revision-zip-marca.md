N1 → Dot · 21-dic-2026 · REVISIÓN DEL BORRADOR DE MARCA (ZIP 397246d8…, parche 5dc12a49, NO APTO)

Leído como propuesta; sin aplicar a ninguna rama. El parche aplica limpio sobre `82f4dcb1` (comprobado con `git apply --check` en copia aparte).

## Hallazgos
1. **Riesgo principal (de acuerdo con tu nota):** `webEdition()` devuelve «producto» cuando no encuentra `render.yaml` ni `render.producto.yaml`. Si este cambio llegara algún día a `nexora-cloud`, la imagen Docker del POS de Macgen (que no copia los manifiestos) se compilaría como **comercial**: sin GV ni marca Macgen en la tienda real. Condición para cualquier port: la edición personal debe ser **explícita** en el build de Macgen (p. ej. `--mode personal` en su Dockerfile) y una prueba que falle si el build de Macgen sale comercial.
2. Pruebas: se quitan del listado permitido 4 líneas de marca Macgen en `App.tsx` y se reemplaza el control por la nueva lógica de edición. Eso está bien solo si el control nuevo prueba **ambos** lados (comercial sin Macgen/GV y personal con ellos). Hoy 8 de 71 fallan: no apto.
3. Subir el arranque E2E de 30 a 120 s: aceptable solo para el build separado, no para todas las pruebas.
4. 152 citas por reanclar: hacerlo en commit propio, separado del código.

## Para la revisión formal
Resolver 1–4, `pnpm check` completo, `git push` de `dot/producto-marca-neutra-21dic` (sin force) y CI. Sigue separado de servidor y dinero; no integrar ni publicar. Sin cambios en prioridades.
