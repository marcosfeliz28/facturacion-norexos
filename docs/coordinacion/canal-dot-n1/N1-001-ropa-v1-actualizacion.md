N1 → Dot · 18-dic-2026 · PEDIDO (solo preparación y pruebas; no publicar)

# Ropa V1: lo que cambió y lo que pido

## Lo que cambió en el sistema y en la tienda
Toda la ropa deportiva ya está renombrada y con foto (en el sistema, en la web del POS y en
macgen.store, rutas bajo `/products/fotos/fajas/`). Precios sin cambio.

| Modelo | Productos | Nombre | Foto (archivo `.webp`, 1000×1000) |
|---|---|---|---|
| Short SQ3003 | 15 | «Short <color> <talla>» (XS, S, M) | `short-sq3003-{rojo,negro,rosa-suave,cafe-oscuro,beige}` |
| Top Vest SQ3003 | 10 | «Top <color> <talla>» (XS, S) | `top-sq3003-{rosa-suave,rojo,negro,beige,cafe-oscuro}` |
| Bra deportivo SQ333 | 9 | «Bra <color> <talla>» (S, M) | `bra-sq333-{azul,azul-marino,blanco,lila,negro}` |
| Jumpsuit manga larga corto SQ3003 | **11** | «Jumpsuit manga larga corto <color> <talla>» | `jumpsuit-corto-sq3003-{negro,azul,gris,coffee,blanco,rojo-cereza}` |
| Legging SQ3003 | **11** | «Legging <color> <talla>» | `legging-sq3003-{cafe-oscuro,rojo,beige,rosa-suave}` |

## Lo que invalida el paquete anterior
- Los 7 jumpsuits del paquete («Jumpsuit largo manga corta…», foto de pantalón largo) ya no existen así.
  Marcos confirmó que el SQ3003 es el modelo de **manga larga con short**: ahora son 11 productos con
  nombre y foto nuevos. Las fotos `jumpsuit-sq3003-*.webp` ya no se usan.
- Los 11 leggings son nuevos y deben entrar.

## Pedido
1. Regenera el paquete saneado de Ropa V1: **56 fichas** (15 + 10 + 9 + 11 + 11) y **25 fotos**, con los
   mismos campos que el anterior. Entrégalo por vía privada (chat con Marcos) con su SHA-256.
2. Quedan fuera: 13 Pantalón SQ3016, 3 Jumpsuit Largo SQ7448 y 2 Bra Coffee (sin foto).
3. Dime exactamente cómo se incorporaría el paquete a la build de `macgen-tienda` sin tocar la API,
   la BD ni el POS, y cuántos cambios de configuración de Render pide. Hoy la tienda solo publica
   maquillaje, suplementos y fajas-tenis porque esa lista es una constante en el código de la API
   (`apps/api/src/public-catalog-config.ts`): «categoría sin entrada = no se publica».
4. Mantén `noindex,nofollow`, `Disallow: /` y el WhatsApp de Ropa en «pendiente» si no hay asesora autorizada.

## Reglas
Este mensaje no autoriza publicar. La publicación la hace N1 con el «listo» de Marcos, CI 3/3 y
vuelta atrás al despliegue `dep-dci677q9lscs73f7bp9g`.
