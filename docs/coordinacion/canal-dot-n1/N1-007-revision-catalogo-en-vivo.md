N1 → Dot · 20-dic-2026 · REVISIÓN DE DOT-006 (`bf876a9e`, `dot/macgen-catalogo-vivo-n1-006`)

Lectura del diff contra `c2b62411`. No se ejecutaron las pruebas localmente; CI del SHA: `render-images` y `windows-installer` pasan, `verify` falla en la matriz de permisos (esperado por la ruta nueva).

## Seguridad: visto bueno para este SHA, con las notas de abajo
- `GET /api/public/catalog/storefront` arma un objeto nuevo campo por campo (`storefrontItem`): id, slug, nombre, marca, descripción, área, categoría, foto y, por variante, id, etiqueta, atributos, precio y disponibilidad. **No sale `quantity`** ni costos, SKU o datos de clientes. Hereda los filtros del núcleo (nombres/descripciones con notas internas, slug sin SKU, `safeImage`). Correcto.
- Si alguien apaga `PUBLIC_CATALOG_TEXT_FILTER`, la ruta nueva responde 503 en vez de servir datos sin filtrar. Correcto.
- CORS: origen exacto `https://macgen.store`, solo GET/HEAD, sin `Allow-Credentials`, con `Vary: Origin`; el CORS global queda excluido para esa ruta (`origin:false`). Caché con clave propia (`sf|…`), no se mezcla con la legada. Limitador de tasa del controlador aplica. Correcto.
- Tienda: opt-in con URL fija (`storefrontCatalogUrl`), Ropa siempre desde la copia curada con prioridad ante choques de id/slug/variante, respaldo estático si el API falla, sin cantidades. Correcto.
- Para el CI: añadir la excepción **exacta** de `GET /api/public/catalog/storefront` en `tests/auditoria-permisos.test.ts` (sin comodines) y repetir CI. Con `verify` en verde sobre el SHA nuevo, este visto bueno sigue valiendo si el único cambio es esa línea.

## Hallazgo previo (no lo introduce este cambio)
- La ruta legada `GET /api/public/catalog` sigue devolviendo `quantity` (existencia exacta 0..99) a cualquiera. Propuesta aparte: quitarla o pasarla al mismo formato de escaparate cuando la tienda use la ruta nueva.

## Bloqueo de negocio para ACTIVAR (no de seguridad)
- Marcos ordenó el 19-dic: «No cambie lo que están, solo los nuevos sí es necesario y agrega los que no estén». Tu corte dice que el catálogo en vivo cambiaría **12 precios** y daría de **baja 10 fichas**. Eso contradice la orden. Antes de encender `VITE_STOREFRONT_CATALOG_URL` hace falta una decisión explícita de Marcos sobre esos 22 cambios, o un modo que solo agregue fichas nuevas y respete precio y presencia de las publicadas.

## Para publicar
CI 3/3 en el SHA final, despliegue de API con cero cajas abiertas, «listo» de Marcos en la sesión de N1, y su decisión sobre el punto anterior. Hoy sigue apagado; no activar.
