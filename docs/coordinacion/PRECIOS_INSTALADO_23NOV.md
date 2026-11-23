# Instalado de pago único: precios, mejora y renovación (propuesta de Claude nube, 23-nov-2026)

Marcos delegó el precio («el que tú entiendas»). **Son precios propuestos: Marcos puede cambiarlos.** Hasta que los confirme, no se anuncian en `/venta/`.

## Precio (RD$, ITBIS incluido)
Regla: pago único = **18 mensualidades** del mismo plan en la nube; renovación anual = **3 mensualidades**. Mismos límites que el plan.

| Plan instalado | Sucursales · cajas · usuarios | Pago único | Renovación anual |
|---|---|---|---|
| Autoservicio | 1 · 1 · 2 | 22,500 | 3,750 |
| Básico | 1 · 2 · 3 | 36,000 | 6,000 |
| Pro | 2 · 6 · 10 | 72,000 | 12,000 |
| Premium | 5 · 20 · 30 | 126,000 | 21,000 |

Incluye el primer año de soporte y actualizaciones. **No incluye IA** (la IA va por la nube; los paquetes se deciden después) ni respaldo en la nube.

## Mejora de plan (por ejemplo Básico → Pro)
Se paga la **diferencia de precio** (Pro − Básico = 36,000). Se emite una licencia nueva con los límites del plan nuevo; reemplaza a la anterior y **conserva la fecha de soporte** que ya tenía. Bajar de plan no se reembolsa.

## Renovación anual (soporte y actualizaciones)
- 30 días antes de vencer el soporte, el sistema avisa (`support: "expiring"`).
- El cliente paga por transferencia verificada (igual que la nube). Se emite una licencia con `supportUntil` un año más: desde la fecha en que vencía si renovó a tiempo, o desde la fecha de pago si renovó tarde.
- **Si no renueva, el sistema sigue vendiendo**; solo pierde actualizaciones y soporte.
- Con pocos clientes se hace a mano (herramienta `instalador/tools/licencia-emitir.mjs`); con más, se automatiza desde el servidor de licencias de la nube.
