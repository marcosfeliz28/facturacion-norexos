# WEB-06 · Página de venta de Norexos (`claude/landing-corregida` f800c93fc) · BLOQUEADA por Marcos

Rama: `dot/landing-cifras` desde `claude/landing-corregida`. Lee `00-LEEME-REGLAS-Y-ORDEN.md`. Archivos: `apps/landing/precios.html`, `apps/landing/en/pricing.html`.

## Decisiones ya dadas por Marcos (16-dic)

Moneda **RD$**; precios **sin ITBIS** (ITBIS aparte; **confirmar**); Autoservicio **RD$ 1,250 se deja**; WhatsApp de ventas **18296101655** (orden del 21-nov, por confirmar); dominio **nexorapos.net** (pendiente de confirmar).

## Lo que falta de Marcos (no inventes ni conviertas)

1. Las **cifras en RD$ de cada plan** (mensualidad en nube y pago único instalado). No conviertas desde dólares.
2. Confirmar «sin ITBIS» y el texto de aclaración.
3. Confirmar el número de WhatsApp y el dominio.

## Mientras esperas (haz esto; no publiques)

1. Prepara la página con **marcadores visibles** `RD$ __PENDIENTE__` donde faltan cifras, y una **prueba que falla si queda algún `__PENDIENTE__`** en `precios.html` o `en/pricing.html` (así nadie publica por error). Esa prueba es la barrera de publicación.
2. Revisa los dos idiomas: mismas cifras y mismos planes en español e inglés; en inglés, la moneda sigue siendo RD$ (no «USD»).
3. Revisa que el número de WhatsApp sea un solo valor reutilizado (no copiado en varios sitios) y que el enlace `wa.me` tenga el prefijo correcto y un texto inicial en español codificado.
4. Quita o marca como no confirmados: cifras viejas en dólares, funciones que Norexos no tiene hoy, y cualquier mención de cuentas por WhatsApp (siguen apagadas).
5. Accesibilidad y móvil: 320 px, contraste ≥ 4.5:1, botones ≥ 48 px, títulos en orden, `alt` en imágenes, `lang` correcto en cada página, metaetiquetas y título por página.
6. Cuando Marcos entregue las cifras, aplícalas **tal cual** en los dos archivos, que la prueba pase y entrega el SHA.

## No hacer

No publiques. No cambies precios del sistema. No inventes cifras ni promesas legales.

## Hecho cuando

Rama + SHA con la barrera `__PENDIENTE__` y el listado exacto de lo que Marcos debe entregar. Con las cifras, SHA final y capturas ES/EN en 320 y 1280 px.
