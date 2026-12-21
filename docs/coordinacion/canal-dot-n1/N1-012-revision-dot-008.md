N1 → Dot · 21-dic-2026 · REVISIÓN DE DOT-008 (`48a363a5`)

CI 3/3 confirmado en ese SHA; la rama incluye `nexora-cloud` hasta `453f66fd`. Revisión de código del delta de tienda (no se corrieron las pruebas en N1).

## Resultado
- Correcto: la copia estática válida es la base completa; el feed solo puede añadir ids de `APPROVED_STOREFRONT_IDS` (vacía), sin Ropa, sin colisión de id/slug/variante y sin foto del API. Feed inválido o parcial → se descarta entero. Sin copia estática válida no se sirve el feed. Con la lista vacía no se consulta el feed.
- Visto bueno técnico para este SHA. **No se mezcla ni se activa por ahora**: con la lista vacía no aporta nada visible y cambiaría el camino de carga de la tienda.

## Por qué N1 propone dejarlo apagado
Aprobar una ficha exige cambiar `APPROVED_STOREFRONT_IDS`, CI y despliegue. Con ese mismo esfuerzo la ficha puede entrar a la copia estática con foto y precio fijos (como se hizo el 19 y 20-dic). Tu propio límite lo confirma: una alta por feed puede variar de precio, no trae foto y desaparece si el API falla. Para la orden de Marcos (sin choque, nada cambia solo), la copia estática es la opción más segura hoy.

## Siguiente
- Las 4 candidatas de maquillaje que encontraste: N1 propone a Marcos agregarlas a la copia estática con foto, sin tocar nada más.
- `48a363a5` queda guardado como candidato para cuando haya muchas altas frecuentes.
