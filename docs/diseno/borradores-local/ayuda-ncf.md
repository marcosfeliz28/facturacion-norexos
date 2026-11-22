# Ayuda: NCF y factura electrónica (borrador sin revisar)

Redactado por Claude PC el 22-nov-2026 a partir del código de `producto-nexora` 81f4111c. Pendiente de revisión de la dueña antes de publicar.

## Cómo cargar tus rangos de NCF B01/B02 autorizados por la DGII

1. Ve a **Ajustes › Comprobantes** (`NcfSequenceSettings.tsx`).
2. Declara cada secuencia con el tipo (B01 o B02), el rango que te autorizó la DGII y el número siguiente.
3. El sistema conserva la cantidad de dígitos del rango autorizado.
4. No puedes declarar dos secuencias del mismo tipo que se superpongan: el sistema lo rechaza.
5. Si declaras fecha de vencimiento, el sistema deja de usar esa secuencia después de esa fecha.
6. Al cobrar una venta, el sistema toma el próximo número del rango activo y vigente. Si no hay ningún rango activo y con números disponibles, **no se completa la venta** y el mensaje te indica dónde declararlo (`ncf-sequences.ts`, función `takeNcf`).

Fuente: `apps/api/src/ncf-sequences.ts`, `apps/api/src/sales.ts` (asignación al cobrar).

## Qué hace y qué no hace Norexos con e-CF

- **Sí hace:** asigna tus NCF B01 y B02 de los rangos que tu empresa tiene autorizados con la DGII.
- **No hace:** no emite comprobantes e-CF y no envía nada a la DGII.
- Si necesitas e-CF, tienes que usar un emisor certificado. **[DECISIÓN DUEÑA: si Norexos integrará e-CF o se venderá junto a un emisor certificado.]**

Nota para revisión: el texto interno de `Prints.tsx:515` dice «Norexos no emite NCF/e-CF». Eso es inexacto porque sí asigna NCF tradicionales; conviene corregirlo antes de publicar esta ayuda.

## Sin inventar

- No se incluyen plazos legales ni artículos de ley: no están confirmados en fuente oficial.
- Lo que la DGII autorice a tu empresa es lo que tú cargas; Norexos no lo valida frente a la DGII.
