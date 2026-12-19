# macgen.store · hechos verificados y borradores (NO PUBLICAR)

> Borrador interno de N1, 19-dic-2026. Sin valor legal: lo marcado **[VALIDAR]** lo debe confirmar Marcos y revisar un abogado (Ley 172-13 de protección de datos personales y Ley 358-05 del consumidor). No reutiliza los textos de `docs/legal/` (son del POS interno, con placeholders) ni adopta los 30 días del POS como regla de la tienda.

## 1. Hechos verificados en el código y en vivo (19-dic-2026)
| Tema | Hecho | Cómo se comprobó |
|---|---|---|
| Datos que pide la cotización | Nombre, teléfono y nota opcional. Se arman en el navegador y se pasan a un enlace de WhatsApp; no hay envío a un servidor propio. | `apps/tienda/src/orders.ts`, `whatsapp.ts`; prueba en Chromium: 0 peticiones POST y 0 hosts externos |
| Qué guarda el navegador | `localStorage`: carrito, tema de color y, si se activan cuentas, la sesión. Sin cookies. | `cart.ts`, `App.tsx`, `accounts.ts` |
| Analítica / píxeles | Ninguna en el código ni en `index.html`. Fuentes alojadas en el propio sitio. | búsqueda en `src/` e `index.html`; prueba: 0 hosts externos |
| Cuentas de clientes | Apagadas (`VITE_ACCOUNTS_ENABLED`). Código en revisión, sin publicar. | `config.ts` |
| «Avísame cuando llegue» | Apagado (`VITE_FEATURE_STOCK_ALERTS`). Pediría correo y consentimiento. | `config.ts`, `avisos.ts` |
| Pagos en línea / transferencia | Apagados. La tienda no cobra. | `config.ts` |
| PDF de proforma | Se genera en el navegador, 1 página, «Cotización / Proforma, no fiscal, ITBIS incluido». Sin teléfono ni nombre del cliente. | prueba con carrito ficticio |
| Destino de WhatsApp de Ropa | Es el mismo destino que Fajas (confirmado por Marcos el 19-dic). | prueba con navegación interceptada |

## 2. Preguntas para Marcos (no puedo inventarlas) **[VALIDAR]**
1. **Operador público:** razón social, RNC y dirección que firmarán la tienda (¿Grupo Macgen? ¿persona jurídica o física?).
2. **Canal oficial de contacto** para consultas, quejas y derechos sobre datos (WhatsApp, correo): ¿cuál?
3. **Datos y finalidad:** hoy se piden nombre y teléfono solo para armar la cotización por WhatsApp. ¿Se necesita guardar algo más? ¿Para qué (cotizar, avisar, mercadeo)?
4. **Teléfono adicional** (el del cliente en el formulario además del chat de WhatsApp): el chat ya muestra el número del cliente. ¿Es necesario pedirlo? Mi recomendación técnica: decidirlo antes de publicar el aviso, porque cada dato pedido obliga a justificarlo.
5. **Retención:** ¿por cuánto tiempo se conservan los chats y cotizaciones de WhatsApp? Hoy no hay base de datos de la tienda, así que la retención la fija el uso de WhatsApp por la asesora.
6. **Analítica:** hoy no hay ninguna. ¿Se quiere poner (Search Console no instala nada en el sitio)? Si sí, requiere aviso y posiblemente consentimiento.
7. **Entrega, devoluciones y garantías por WhatsApp:** ¿se entrega a domicilio o se recoge? ¿Plazo y condiciones de devolución o cambio por área (suplementos, maquillaje, fajas, ropa)? ¿Quién da garantía? **No** se debe copiar el plazo de 30 días del POS.

## 3. Borrador de aviso previo a WhatsApp (para mostrar antes de abrir el chat) **[VALIDAR]**
> Vas a abrir WhatsApp con un mensaje que contiene tu nombre, tu teléfono y los productos que elegiste, para que una asesora de [ÁREA] de [OPERADOR LEGAL, RNC] te responda. Solo usamos esos datos para responder tu cotización. No guardamos tu selección en nuestros servidores; la conversación queda en WhatsApp y se conserva [PLAZO]. Para consultar, corregir o pedir que borremos tus datos escribe a [CANAL]. La cotización no es una factura fiscal y está sujeta a disponibilidad.

## 4. Esquema de política de privacidad (a completar con las respuestas de la sección 2) **[VALIDAR]**
- Quién es el responsable (1) · qué datos (3, 4) · para qué (3) · con quién se comparten (WhatsApp/Meta como canal; ¿otros?) · cuánto tiempo (5) · cómo ejercer derechos (2) · almacenamiento local del navegador (carrito, tema) · sin analítica ni cookies de terceros (6, a reconfirmar el día de publicar).

## 5. Esquema de entrega, devoluciones y garantía (a completar con la pregunta 7) **[VALIDAR]**
- Por área: plazo, estado del producto, quién asume el envío, productos que no admiten cambio (higiene, suplementos abiertos), garantía y quién la gestiona, y cómo se solicita por WhatsApp.

## 6. Responsables y estado
| Punto | Responsable | Estado |
|---|---|---|
| Respuestas 1–7 | Marcos | pendiente |
| Revisión legal del texto | Abogado de Marcos | pendiente |
| Colocar el aviso en la tienda | Diseño / Dot construyen; N1 revisa y publica con 3 CI y el «listo» de Marcos | no iniciado |

**No probado:** nada de esto se ha mostrado en la tienda; no se verificó con un abogado; la prueba de carritos se hizo solo en Chromium móvil contra producción con navegación a WhatsApp interceptada (sin enviar nada).
