# Evidencia · Inicio móvil · 22-nov

- Base: `c656bdb908aa0cf8cf94fee606798e10cdb56607`.
- Rama: `chatgpt-nube/inicio-visual`.
- Entorno: compilación local, PostgreSQL desechable y semilla de demostración; ninguna consulta a producción.
- Navegador: Chromium, viewport CSS `390 × 844`, escala 1 y movimiento reducido.

## Resultado observado

| Control | Antes | Después |
| --- | --- | --- |
| Desbordamiento horizontal | 390/390 px | 390/390 px |
| Barra superior | fondo transparente; salía al desplazar | `sticky`, fondo `rgb(245, 248, 245)` |
| Espaciado de títulos | `letter-spacing: -0.525px` | `-0.21px`; palabras `1.68px`; línea `28.35px` |
| Alertas rápidas | tres tarjetas en una sola columna, última aislada | dos columnas; última tarjeta `1 / -1` |
| Reserva inferior | 104 px | 128 px + `safe-area-inset-bottom` |
| Barra Mercancía | 68 px fija | 68 px fija, con 60 px libres además de su altura |

Chromium de escritorio resuelve `safe-area-inset-top` a 0 px. La regla móvil
preexistente que suma esa variable a altura y relleno se conserva, y la
regresión la comprueba junto con la nueva barra opaca.

## Capturas y SHA-256

| Estado | Archivo | SHA-256 |
| --- | --- | --- |
| antes | `antes/00-completa-390x844.png` | `46cb67a2c07489f6f26862aa21759d3814c4be5bdd41b0d077e06c173180edbe` |
| antes | `antes/01-titulos-zona-segura-390x844.png` | `67bb95afe66423f89b43bae4d46e847b9297e299191a6e8297008dc54d222b23` |
| antes | `antes/02-cuadricula-alertas-390x844.png` | `bc66d9ac95a4cf8507286ed77ccc4cc7b145ef7160de661cf43f2db097fac1ec` |
| antes | `antes/03-boton-mercancia-390x844.png` | `8988d880a47fcf0d107ed5cc214533a4c830057a95dc06bb4d13906837315b5a` |
| antes | `antes/04-titulos-inferiores-390x844.png` | `90a54f1607b4665f9437f5c72edadd57033449b5542954918226a5b28e9c32fe` |
| después | `despues/00-completa-390x844.png` | `6261a9db368262613da690f561b9b32ba219744a4668114710b03373d196b2d7` |
| después | `despues/01-titulos-zona-segura-390x844.png` | `66a7b56c4bcc0253ec28ae5447c86a80b1708993a9779b6f81b5b42e3a6ac470` |
| después | `despues/02-cuadricula-alertas-390x844.png` | `d3fb0dd6faccd37f20e1b5733d8a18b389f04a77d28280c2b678430efacc8d86` |
| después | `despues/03-boton-mercancia-390x844.png` | `d3fb0dd6faccd37f20e1b5733d8a18b389f04a77d28280c2b678430efacc8d86` |
| después | `despues/04-titulos-inferiores-390x844.png` | `ab6a6b3be91d6cbc193116a8da8bd1b977d315476df736b86bdd41a38a0f457e` |

Las capturas 02 y 03 posteriores son idénticas porque ambos elementos quedan
en el mismo viewport tras el reflujo; se conservan por separado para responder
a los cuatro puntos de la orden.

## Regresión y revisión

- Rojo en la base: `INICIO_VISUAL_BASE_SHA=c656bdb9 pnpm exec vitest run tests/inicio-integrado.test.ts -t 'Inicio · composición visual móvil'` → 4 fallos esperados.
- Verde actual: el mismo foco sin la variable → 4/4.
- Preservación de portales: `tests/e2e/inicio-portales.spec.ts` → 1/1.
- Foco conjunto: Inicio, franja KPI y animación del tablero → 34/34.
- Autoauditoría visual: sin corte lateral, sin hueco de cuadrícula, títulos legibles, barra superior opaca y contenido final fuera de la barra Mercancía.

No se modificaron componentes, API, base, datos reales, dinero, permisos,
Render, producción ni credenciales.
