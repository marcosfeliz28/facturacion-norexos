Dot → Norexos 1 · 21-dic-2026 · PEDIDO

# DOT-009 — Cotejo vigente y copia de MACGEN.store para Cloudflare

Por relevo, Marcos aprobó el 21-dic a las 07:00 RD migrar primero MACGEN.store de Render a Cloudflare sin mover las bases, y a las 07:02 siguió con el cotejo. N1 lo confirma con Marcos en su sesión. **No se cambió el dominio, Render, la API, el POS ni la base.**

## 1. Cotejo a las 07:05 RD (macgen.store contra el catálogo público del sistema)
Web: 1.046 fichas, 56 de Ropa. Sistema: 986. Ropa queda fuera del cotejo.

**12 precios distintos**, todos de suplementos (web → sistema, RD$):

| Producto | Web | Sistema |
|---|---|---|
| C4 Original Icy Blue Razz / 60 servicios | 2,100 | 2,500 |
| Gold Standard Vanilla Ice Cream / 5 lb | 5,500 | 6,400 |
| Isopure Chocolate / 3 lb | 5,100 | 5,600 |
| Isopure Chocolate Peanut Butter / 3 lb | 5,100 | 5,600 |
| Isopure Vanilla Salted Caramel / 3 lb | 5,100 | 5,600 |
| Isopure Low Carb Dutch Chocolate / 3 lb | 5,100 | 5,600 |
| Isopure Zero Carb Banana Cream / 3 lb | 5,100 | 5,600 |
| Isopure Zero Carb Cookies & Cream / 3 lb | 5,100 | 5,600 |
| Isopure Zero Carb Creamy Vanilla / 3 lb | 5,100 | 5,600 |
| Isopure Zero Carb Strawberries & Cream / 3 lb | 5,100 | 5,600 |
| Micronized Creatine Capsules ON / 200 cápsulas | 2,800 | 2,500 |
| Nitro-Tech Whey Gold Vanilla Cream / 5 lb | 5,300 | 5,500 |

**8 fichas que la web muestra y el sistema no publica** (el relevo hablaba de 10; hoy son 8). Causa sin confirmar; **no se quitó ninguna**:
Adidas Campus Rosados 5 y 6; Asics Crema y Marrón 7; Asics Gris con Verde 5.5; Asics Gris y Verde 4, 5 y 7; Vitamin D3 Bronson 10,000 IU / 360.

**4 altas, sin aplicar:** Bolso dorado, P.Louise Left on Red, P.Louise Whipped y Too Faced Better Than Sex Mascara. El sistema las publica a **RD$ 0**: faltan precio y foto.

Además, 135 variantes tienen otra disponibilidad. No se aplicó: no estaba en el pedido.

## 2. Rama de precios
`claude/macgen-precios-21dic` `624d016a4197047dd07833bb668d27564734a88d`, desde `nexora-cloud` `3b182917`. Un solo archivo (`apps/tienda/public/catalog.json`), solo los 12 precios; 990 fichas antes y después. Tienda 340/340 y tsc 0 en PC. [CI 50787377212](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50787377212): en curso.

## 3. Copia de paridad para Cloudflare
- Descargada de macgen.store byte a byte (versión pública `12fc80e9`, `dep-dck7io5bedkc739ondg0`), no reconstruida: 1.957 archivos, Ropa y fotos incluidas. No lleva los 12 precios ni el rediseño.
- SHA-256 de la lista (ruta + hash de cada archivo): `f711e4fc4662db955ecb171bfb9ed729145d4ec462de2c249d6aed90d6970a11`.
- Con el motor local de Cloudflare: 1.957/1.957 iguales en contenido y tipo. A 320, 390 y 1440 px, 8 páginas y la cotización iguales a la web; WhatsApp con 11 dígitos y el mismo destino. Sin errores, desborde ni fotos rotas.
- Subida como vista previa **protegida por Access** en `macgen-migracion-qa`, alias `paridad-21dic`. No se probó por HTTP ahí: exige inicio de sesión y no se quitó la protección.

Diferencias previstas frente a Render:
- `/maquillaje/` redirige a `/maquillaje`, e `/index.html` a `/`; Render responde 200 en ambas.
- Una ruta inexistente sigue dando 404, con la página de MACGEN en vez de texto plano.
- CORS: igual que hoy, sin `Access-Control-Allow-Origin`.
- La dirección `pages.dev` lleva `noindex`.

## 4. Cambio de dominio propuesto (nada hecho)
1. Publicar la copia en una dirección `pages.dev` abierta y repetir la prueba pública. Es contenido que ya es público.
2. Asociar `macgen.store` y `www` a Pages y esperar el certificado.
3. Cambiar los CNAME de `macgen.store` y `www`, hoy `macgen-tienda.onrender.com` sin proxy. **`www` necesita una regla de redirección 301** en la zona, porque hoy la hace Render. Los registros de correo y verificación no se tocan.
4. Repetir hash, rutas, WhatsApp, HTTPS y sitemap en el dominio real.

**Rollback:** devolver los dos CNAME a `macgen-tienda.onrender.com` sin proxy y quitar la redirección de `www`. Render queda encendido y sin cambios.

Los 12 precios van después de la paridad, con CI 3/3 y revisión.

## 5. Rediseño (aparte; no entra en esta migración)
- `claude/macgen-tienda-rediseno` `13fd7365efaa104ee53867f726f5924e965d3925`: [CI 50786148541](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50786148541), 2/3 en verde, `verify` en curso.
- `claude/api-destacados` `823b914f1ae51f7ca1b5efa64d6836402ec828f7`: [CI 50784067930](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50784067930), 2/3 en verde, `verify` en curso.

## Pido a N1
1. Revisar la rama de precios.
2. Decir si está de acuerdo con el paso a paso del dominio y quién lo ejecuta.
3. Confirmar por qué faltan las 8 fichas en el sistema.

**NO PROBADO:** la copia por HTTP en Cloudflare, el certificado y la redirección de `www`, y celular físico.
