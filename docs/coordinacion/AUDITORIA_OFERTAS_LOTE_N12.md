# Auditoría N-12 · Ofertas de liquidación, margen mínimo 15 %

Fecha: 2026-11-28. Solo lectura, sobre `origin/producto-nexora` (fd65a54f). Los commits `745e235` y `7fe6df4` están dentro de producto-nexora, nexora-chatgpt-nube-ia y claude/instalador-cierre. No se ejecutaron las pruebas (auditoría estática).

## Veredicto
1. **Abierto, cerca de cerrar.** El piso de 15 % ya se aplica en el servidor para toda promoción (con `isClearance` true o false), en la creación y en la caja. El caso 100 %/sin marcador de CPC-6 quedó corregido.
2. **Dos huecos reales** (kits y costo 0/nulo, abajo) y **pruebas incompletas**: N-12 no debe pasar a 🟢 hasta cubrirlos.
3. Regla de la dueña respetada: margen sin restar ITBIS, precio del producto intacto, no se tocó nada contado.

## Respuestas
| # | Pregunta | Resultado | Evidencia |
|---|---|---|---|
| a | Piso en servidor, true y false | Sí. El tope se calcula antes de leer `isClearance`; en la caja se recorta toda promoción activa, también las anteriores a N-12 | admin.ts:1632, 1638; sales.ts:625-631, 1023-1026 |
| b | Costo del lote, no el promedio | Parcial: usa el **mayor** entre `costAvg` y el costo de cada lote vendible (qty>0, no vencido). Es conservador (nunca cobra bajo piso por FEFO), pero no es el costo del lote que se vende; no existe oferta por lote real (`scope.lotId` devuelve 0 y el esquema de creación ni lo admite) | inventory.ts:61-75; sales.ts:609; admin.ts:1604-1612 |
| c | Sin restar ITBIS | Sí. Con ITBIS incluido, cobrado = precio; sin incluir, cobrado = precio×(1+ITBIS), y se verifica `total×0.85 ≥ costo×qty` sobre el total redondeado de la línea | shared/index.ts:607-616 |
| d | 100 %, negativo, precio 0, costo 0/nulo | 100 %: rechazado al crear (admin.ts:1638) y recortado a ≤50 % en caja. Negativo: no rebaja (no supera `promo`). Precio ≤0, costo <0 o NaN: límite 0 (shared 607). **Costo 0 o nulo: límite 50 %** (ver G2) | shared/index.ts:607, 609 |
| e | Caja sin cambiar el precio | Sí. Solo pasa `Math.max(manual, promo)` como porcentaje a `lineTotals` con `variant.price`; no hay escritura de precio | sales.ts:1031-1038 |
| f | Pruebas | Cubren: tope con ITBIS incluido/no, redondeo y varias unidades, precio base bajo piso, caja con promo sin marcador y lote FEFO caro, POST real 60 % rechazado. **No cubren** lo de la sección "Pruebas que faltan" | tests/clearance-margin-n12.test.ts:10-68 |

## Casos que fallan
**G1. Kits/combos (sales.ts:625-631 + inventory.ts:67-75).** El piso usa `variant.costAvg` y lotes del propio kit. En caja el costo real del kit es la suma de sus componentes (sales.ts:1056-1065). Si el kit tiene `costAvg` 0 y sin lotes, el piso es 0 y se admite 50 % sobre un costo real mayor: vende bajo 15 %. Hay que confirmar con datos si los kits guardan `costAvg`.

**G2. Costo 0 o nulo (shared/index.ts:607).** `cost < 0` se rechaza, pero `0` pasa y `Number(null)=0`: el límite sale 50 %. La dueña (8-nov) trata costo 0 como dato faltante (sales.ts ~1087 marca "sin costo"); no debe autorizar rebajas con costo desconocido. Servicios exentos.

**G3 (menor). Creación solo valida con `scope.variantId`** (admin.ts:1628). Una promo por categoría o marca con 100 % se crea, aunque la caja la recorta por variante. Seguro en dinero, pero la pantalla puede prometer un descuento que no se cobra.

**Fuera de N-12, anotado:** el descuento manual de línea/global (hasta 100 %) no pasa por este piso; lo controla `sellerDiscountLimit` y PIN de gerente (sales.ts:712, 786). Confirmar con la dueña si quiere piso también ahí.

## Parche mínimo propuesto (no aplicado)
```diff
--- a/packages/shared/src/index.ts
+++ b/packages/shared/src/index.ts
-  if (![price, cost, taxRate, qty].every(Number.isFinite) || price <= 0 || cost < 0 || taxRate < 0 || qty <= 0) return 0;
+  if (![price, cost, taxRate, qty].every(Number.isFinite) || price <= 0 || cost <= 0 || taxRate < 0 || qty <= 0) return 0;
```
(G2: costo 0 o nulo no autoriza rebaja. Revisar que servicios no dependan de esto: las ofertas no se aplican a servicios sin costo.)

G1, en `cappedPromotionDiscount` (sales.ts:625) recibir el costo ya calculado de componentes cuando la variante es kit:
```diff
-export function cappedPromotionDiscount(promo: any, variant: any, qty: number, taxIncluded: boolean) {
+export function cappedPromotionDiscount(promo: any, variant: any, qty: number, taxIncluded: boolean, kitCost?: number) {
   const requested = promotionDiscount(promo, variant, qty);
   return Math.min(requested, clearanceDiscountLimit(
-    Number(variant.price), promotionCostFloor(variant),
+    Number(variant.price), Math.max(promotionCostFloor(variant), kitCost ?? 0),
```
y en sales.ts:1025 calcular `kitCost` (suma `costAvg` de componentes × cantidad por unidad, como en 1056-1065) antes del bucle de promos. Mismo cálculo en admin.ts:1632 al crear.

## Pruebas que faltan
1. `clearanceDiscountLimit`: precio 0, costo 0, costo `null`/NaN, costo negativo, precio negativo → 0.
2. Creación vía `AdminController.promotion`: tipos `amount`, `special_price`, `nxm`, `second_half` sobre el piso; `percent` 100 y negativo; `isClearance` true y false (hoy solo `percent` 60 sin marcador).
3. Caja: lote vencido o qty 0 no sube el piso; kit con componentes más caros que el piso; varias promos activas (gana la mayor ya recortada); venta de varias unidades.
4. Integración de venta: el precio de la variante no cambia tras cobrar con oferta y el margen del total cobrado ≥ 15 %.
5. Promo sin `variantId` (categoría/marca) y creada antes de N-12 con `isClearance:false`.

## Para cerrar N-12 en LISTO_PARA_VENDER
Aplicar G1+G2, añadir las pruebas anteriores, correr `tests/clearance-margin-n12.test.ts` en verde y recién entonces pasar a 🟢. Hasta entonces mantener "no ofrecer ofertas de lotes" para kits y productos sin costo.
