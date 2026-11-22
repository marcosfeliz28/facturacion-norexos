# Fase 1 — Verificación de las afirmaciones de DeepSeek (22-nov-2026)

36 agentes baratos, 2 independientes por punto, contra el código (`producto-nexora`), la página /venta/, los documentos legales y fuentes web. «No confirmado» = no se pudo comprobar.

| # | Afirmación de DeepSeek | Resultado | Evidencia |
|---|---|---|---|
| 1 | /venta/ no menciona e-CF/NCF/DGII | **Cierto** | Sin coincidencias en `apps/web/public/venta/` |
| 2 | Precios sin «+ ITBIS» | **Cierto**, y está sin decidir en Contrato 4.2 y Términos 3.2 | `index.html` planes; marcadores [DECISIÓN DUEÑA] |
| 3 | /venta/ no menciona ventas sin internet | **Cierto** | Sin coincidencias |
| 4 | WhatsApp no está en el pie | **Falso**: está en el pie, en el flotante (tras el hero) y en cada botón | `index.html` ~748 y 771 |
| 5 | Dice «Prueba por invitación» y «Confirmamos canal y horario» | **Cierto** | `index.html` 128 y 670 |
| 6 | Ventas sin conexión: «[SUPUESTO]» | **Existen y corren en la nube, pero apagadas por defecto**; cada empresa las activa con `allowOfflineSales` | `admin.ts:104`, `app.ts:130`, `offline-sales.ts` |
| 7 | Google Drive: ¿subencargado o del Cliente? | **Del Cliente y además NO disponible en la nube** (no se registra con `PRODUCT_TENANCY=required`) | `app.ts:97,134` |
| 8 | «Norexos no emite NCF (solo avisa)» | **Inexacto**: asigna NCF B01/B02 de los rangos que la empresa autorizó con la DGII; **no** emite e-CF ni envía nada a la DGII | `sales.ts:1178-1276`, `ncf-sequences.ts:67-85` |
| 9 | Cookies sin HttpOnly/Secure/SameSite | **Falso**: HttpOnly, Secure (producción) y SameSite=Strict | `auth.ts:404-420` |
| 10 | Subencargados: solo Render | **Cierto** (resto son marcadores) | Acuerdo 6.1 |
| 11 | 99.5 % de disponibilidad | Es **propuesta pendiente**, no fijada | Términos 11.1, Contrato 9.1 |
| 12 | Resend: país «verificar» | EE. UU.; los datos de cuenta se guardan en EE. UU. aunque se elija otra región de envío | resend.com/security/gdpr; resend.com/docs (regiones) |
| 13 | Anthropic: ¿entrena con datos de API? | **No** (Términos Comerciales, sección B); borrado por defecto en 30 días, salvo excepciones | anthropic.com/legal/commercial-terms; página de privacidad |
| 14 | Alegra «~US$19-49» | Búsqueda: facturación desde ~US$14-15/mes; POS ~US$25-39/mes. **No confirmado en página oficial** | alegra.com/rdominicana/precios |
| 15 | ComandPOS «verificar» | RD$5,000 / 7,999 / 9,999 al mes **+ ITBIS**, más implementación RD$30,000–65,000 y e-CF aparte | comandpos.com |
| 16 | TuFacturaRD «solo e-CF, no POS» | **Inexacto**: emite e-CF y vende POS como complemento (dice tener modo offline); US$4.99 / 19.99 / 44.99 al mes | tufacturard.com (afirmaciones del proveedor) |
| 17 | Plazo fiscal «¿10 años?» | **10 años** (Código Tributario, Ley 11-92; artículo exacto no confirmado en fuente oficial) | wipo.int (texto de la ley); DGII NG 01-20 |
| 18 | Calendario e-CF dudoso | Grandes nacionales 2024 (ene/mar/may); pequeños y micro: **15-may-2026**; grandes locales y medianos: fecha exacta no confirmada | dgii.gov.do (listados obligados) |
| 19 | ¿Existe autoridad de datos en RD? | **No hay autoridad general**; la Ley 172-13 se hace valer por habeas data; la Superintendencia de Bancos solo para datos de crédito | multilaw.com, dominicanlaw.com (secundarias) |
| 20 | SLA de otros POS | Ningún proveedor publica un % contractual (no confirmado) | — |

## Consecuencias

- **Legal:** completar 6.1 con Render, Anthropic (EE. UU.) y Resend (EE. UU.); Google Drive sale de la versión nube (dejarlo solo para la instalada) o se dice que no está disponible. Quitar del Acuerdo 7.3 la «Agencia Dominicana de Protección de Datos». Privacidad 8: 10 años.
- **Venta y preguntas frecuentes:** decir la verdad sobre NCF: «Asigna tus NCF (B01/B02) de los rangos autorizados por la DGII; la factura electrónica e-CF aún no». Ojo: pequeñas y micro debían tener e-CF desde el 15-may-2026, y eso limita a quién se le puede vender hoy. **[DECISIÓN DUEÑA: integrar e-CF o vender junto a un emisor certificado]**.
- **Ventas sin conexión:** se pueden anunciar como opción que activa la dueña del negocio, no como algo encendido por defecto.
- **Comparación:** ComandPOS cuesta de 4 a 8 veces más que Norexos y cobra implementación; TuFacturaRD es más barato y ya emite e-CF. La ventaja de Norexos es la caja, el fiado y la IA, no lo fiscal.
- **Texto interno a corregir:** `Prints.tsx:515` dice «Norexos no emite NCF/e-CF», pero el sistema sí asigna NCF cuando hay secuencias configuradas.
