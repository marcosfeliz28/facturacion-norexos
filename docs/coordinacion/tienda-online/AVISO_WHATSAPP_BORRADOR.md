# Aviso previo al botón de WhatsApp y enlaces legales (BORRADOR, 19-dic-2026)

Pedido de Dot/Marcos. Rama `claude/macgen-aviso-borrador`, separada del parche técnico de accesibilidad.
No se publica hasta que Norexos 1 confirme lo de abajo.

## Qué trae
- **Aviso** justo antes del botón «Enviar a … por WhatsApp» en la cotización (texto de Dot, sin añadir plazos ni datos legales):
  «Al abrir WhatsApp, se cargará un borrador con tu nombre, teléfono, selección y nota, si la escribiste,
  dirigido a la asesora que elegiste. Tú decides si lo envías. No es una compra. No incluyas datos sensibles.»
  El botón lo referencia con `aria-describedby`, así que el lector de pantalla lo lee con el botón.
- **Espacios para enlaces** de Privacidad, Términos y Devoluciones (`src/legal.tsx`, `LEGAL_LINKS`): junto al aviso y en el pie.
  Mientras una entrada no tenga `href` **no se muestra nada** (no hay enlaces rotos ni políticas inventadas).

## Para activarlo (Norexos 1)
1. Confirmar operador, condiciones, uso y retención de datos, licencias, analítica y enrutamiento de Ropa.
2. Publicar los textos en la tienda (no se copian las políticas del POS) y poner su ruta en `LEGAL_LINKS`.
3. Revisar que el aviso siga siendo cierto si cambia lo que lleva el mensaje (`src/whatsapp.ts`).

No toca precios, catálogo, cotización, POS ni API.
