# Precios del instalado (pago único)

**PENDIENTE: elige Marcos.** Nada de esto está aplicado; solo describe qué pasa con cada variante.

## Variantes

| | Variante A | Variante B |
|---|---|---|
| 1 caja | 20.000 RD$ | (no se vende con 1) |
| 2 cajas | 22.500 RD$ (20.000 + 2.500) | 20.000 RD$ |
| 3 cajas | 25.000 RD$ | 25.000 RD$ |
| 4 cajas | 27.500 RD$ | 27.500 RD$ |
| Caja extra | +2.500 RD$ | +2.500 RD$ |

A: 20.000 incluye 1 caja; cada caja extra +2.500.
B: 20.000 incluye 2 cajas, 25.000 incluye 3, y cada extra +2.500.

Diferencia práctica: B regala efectivamente la 2.ª caja (en A cuesta 22.500). B es más simple de explicar y es lo que más se vende (tienda con 2 cajas).

## Cómo se mapea a la licencia v3

La venta no vive en el código: se refleja en el límite `boxes` de la licencia que emite Norexos (`limits` en las altas: `branches`, `boxes`, `users`).

- Variante A, 1 caja pagada: `limits.boxes = 1`; con 1 extra: `2`; etc.
- Variante B, precio base: `limits.boxes = 2`; 25.000: `3`; cada extra suma 1.
- `enforceLicenseLimit` (billing-plans.ts) compara el uso real (`licenseUsage`: terminales aprobadas) con `limits.boxes` al dar de alta; al llegar al tope responde 409 con código `LICENSE_LIMIT` y no deja crear otra caja. Las ventas no se bloquean.
- Si la licencia es de otra PC, el código es `LICENSE_DEVICE_MISMATCH`: altas bloqueadas, ventas siguen.
- Subir de cajas después = emitir una licencia nueva con `boxes` mayor (misma instalación y mismo equipo) y pegarla en Ajustes → Licencia.

## Qué cambia en `billing-plans.ts` según la variante

Hoy `billing-plans.ts` tiene solo los planes mensuales de la nube (`autoservicio`, `basico`, `pro`, `premium`) y el control de límites. **No contiene precios del instalado**: el precio de pago único no se calcula en el código.

- Variante A o B: no hay cambio obligatorio en `billing-plans.ts`; los límites ya salen de la licencia (`perpetualLimits`).
- Lo único que cambia es la regla que usa quien emite la licencia (tabla precio → `boxes`) y, si se quiere mostrar el precio en pantalla, un mapa nuevo precio/cajas aparte de los planes mensuales.
- Variante A: el mínimo emitible es `boxes = 1`. Variante B: el mínimo es `boxes = 2` (no se emite licencia de 1 caja).
- Se recomienda dejar el tope de `boxes` en la licencia como única fuente de verdad.

## Falta decidir (Marcos)

- [ ] Variante A o B.
- [ ] Si la caja extra se puede comprar después al mismo +2.500.
- [ ] Precio de soporte/actualizaciones tras el primer año.
