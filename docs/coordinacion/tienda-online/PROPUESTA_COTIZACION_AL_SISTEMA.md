# Propuesta: que la cotización de la tienda llegue al sistema

Estado: PROPUESTA, no implementada (29-nov-2026). Hoy las cotizaciones salen por WhatsApp (`apps/tienda/src/whatsapp.ts`); `submitQuote` es un stub que no envía nada. La tienda en vivo es de solo lectura (`docs/tienda/API_PUBLICA_CATALOGO.md`): no existe ni se abre ningún endpoint público de escritura. Esto necesita decisión de Marcos antes de construir nada.

## Valor
La vendedora hoy recibe un texto en WhatsApp. Un registro en el sistema daría número de cotización, seguimiento, conversión a venta y evitar re-teclear. El costo es abrir la primera ruta pública de ESCRITURA, que es el mayor riesgo de seguridad del proyecto. Mientras ese riesgo no se acepte, se recomienda seguir con WhatsApp.

## Diseño mínimo seguro (si se aprueba)
1. **Ruta distinta y aislada**: `POST /api/public/quotes` en su propio módulo, deshabilitada por defecto (`PUBLIC_QUOTES_ENABLED=1` para activarla). Nunca reutiliza `PublicCatalogController` ni su guard.
2. **No crea ventas, clientes ni movimientos de inventario ni caja.** Solo inserta una fila en una tabla nueva `WebQuoteRequest` con `tenantId`, RLS y estado `nueva`. Un usuario con permiso la revisa en el sistema y recién ahí puede convertirla (acción autenticada, auditada).
3. **Autenticación**: no hay cuenta de cliente. Se protege con (a) token anti-bot de un solo uso (Cloudflare Turnstile verificado en el servidor), (b) origen exacto permitido (misma lista que `PUBLIC_CATALOG_ORIGINS`, sin credenciales ni cookies), (c) cabecera de idempotencia por solicitud para que un reintento no duplique.
4. **Validación estricta en el servidor** (zod con límites): máx. 20 líneas (igual que la plataforma), cantidad 1..99, ids de variante que existan y estén activas; **el precio y los totales se recalculan en el servidor** con el precio vigente del POS (ITBIS incluido); el precio que mande el navegador se ignora. Nombre 2..80 caracteres, teléfono con formato RD, nota ≤ 300; sin HTML; se escapa al mostrar.
5. **Límites antiabuso**: por IP (p. ej. 5 por hora y 20 por día, con la misma lógica de `ValidatedRateLimitStore`), por teléfono (3 por día), tope global por hora, tamaño de cuerpo ≤ 8 KB, y cola de revisión con tope (si hay más de N nuevas sin atender, se rechaza con 429).
6. **Privacidad**: se guardan solo los datos que el cliente escribe; no se devuelven en la respuesta (solo un número de seguimiento opaco). Sin datos en logs ni en Sentry. Retención definida (p. ej. 90 días si no se convierten).
7. **Sin tocar dinero**: no se emite comprobante fiscal; el aviso «no fiscal» de la tienda se mantiene.
8. **Pruebas obligatorias**: rechazo sin token, precio manipulado ignorado, límite por IP/teléfono, idempotencia, RLS por `tenantId`, y que ninguna ruta pública pueda crear venta o cliente.

## Decisiones para Marcos
- ¿Vale abrir una ruta pública de escritura o se mantiene WhatsApp?
- ¿Quién revisa las solicitudes y en qué pantalla (rol, permiso)?
- ¿Se acepta Turnstile (cuenta Cloudflare) como antiabuso?
- Plazo de retención de datos del cliente.
