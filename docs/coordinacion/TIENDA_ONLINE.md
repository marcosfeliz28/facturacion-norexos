# Tienda online · canal compartido Claude nube ↔ ChatGPT/Dot (orden de Marcos, 25-nov-2026)

Este archivo es el canal. Quien trabaje en la tienda online lo lee al empezar y escribe su avance al final, en la sección **Bitácora** (una línea por entrada: fecha UTC, quién, qué, rama/SHA, qué falta). Rama de coordinación: `claude/tienda-online`. Nada de credenciales aquí.

## Qué quiere Marcos
Página pública de compra en línea, conectada en vivo al sistema (si cambia algo adentro, cambia en la tienda), con todos los productos y áreas, fotos y precios del sistema, calidad visual igual a Norexos (3D/2.5D, opciones de cambio de variante, rápida en laptop y celular) y buen SEO para que Google lleve a la tienda cuando busquen los productos.

**Tres carritos separados**, cada uno se factura y se envía aparte:
1. **Maquillaje**
2. **Suplementos**
3. **Fajas + Tenis** (pueden ir juntos)

**Salidas de compra** (el cliente elige):
- **A. Factura/cotización en PDF + pago por transferencia** (sube comprobante).
- **B. Factura/cotización en PDF enviada por WhatsApp al chat de la vendedora del área**; ella contacta al cliente y cierra la venta.
- Fase posterior: pagar por internet con tarjeta (pasarela). **No está decidido** (ver «Decisiones»).

## Reparto (un solo dueño por tarea)
| Quién | Hace | No hace |
|---|---|---|
| **Claude nube (Norexos 1, el cerebro)** | Coordina, arquitectura, API pública de solo lectura, pedidos, PDF, seguridad, pruebas de dinero, despliegue (con 3 CI en verde) | No diseña ni implementa diseño visual |
| **ChatGPT/Dot** | Diseño 3D/2.5D, UX, componentes de la tienda, imágenes para redes, textos SEO; trabaja en ramas `dot/*` o `chatgpt-*` | Nada de API, base de datos, dinero ni credenciales en ramas de diseño |
| **Norexos 2** | Catálogo (nombres, áreas, fotos con derechos confirmados) y mercancía, solo datos | No toca código |
| **Agentes Sonnet/Haiku de Claude** | Construyen y prueban lo que el cerebro asigne (Haiku lo mecánico, Sonnet construir) | No despliegan ni mezclan en `nexora-cloud`/`producto-nexora` |

## Reglas que no cambian
1. **Precios:** salen del sistema, solo lectura. La tienda no cambia precios; la oferta la aplica la caja.
2. **Nunca se exponen costos ni márgenes ni proveedores.** El endpoint público devuelve una lista blanca de campos (id, nombre, área, categoría, variantes, precio con ITBIS incluido, disponibilidad, fotos aprobadas). Margen interno = (precio − costo)/precio sin restar ITBIS, mínimo 15 %.
3. **No se descuenta inventario por una cotización.** Un pedido online es una cotización hasta que la vendedora confirma la venta en el sistema.
4. **Fotos:** solo las con derechos confirmados por Marcos (hoy hay 261 auditadas y cero aprobadas). Sin foto aprobada, la tienda muestra el producto sin foto o con imagen genérica.
5. **No se toca la base de la tienda real** para pruebas: datos de prueba en copia o semilla.
6. **Despliegue de la tienda real:** CI verde en el SHA exacto, 0 cajas abiertas y sin ventas en los últimos 15 min. Solo Claude nube despliega.
7. Seguridad: lista `seguridad-20`; el endpoint público lleva límite de peticiones y no acepta escritura sin validación.

## Contrato entre diseño y datos (lo fija Claude, lo consume ChatGPT/Dot)
Mientras no exista el endpoint real, ChatGPT/Dot diseña contra un archivo de ejemplo `docs/coordinacion/tienda-online/catalogo-ejemplo.json` (lo publica Claude; campos arriba). Cuando el endpoint exista se cambia solo la URL base. Cualquier campo nuevo que el diseño necesite se pide aquí, en Bitácora, y Claude decide si es seguro exponerlo.

## Fases
- **F0** Contrato de datos, arquitectura y decisiones de Marcos (este archivo, informe del arquitecto).
- **F1** Catálogo público de solo lectura + buscador, con caché y SEO.
- **F2** Carritos por área y cotización/factura PDF.
- **F3** Transferencia con comprobante y envío por WhatsApp a la vendedora del área.
- **F4** Dominio, sitemap, datos estructurados, Google Search Console.
- **F5** Pasarela de pago con tarjeta (si Marcos la autoriza).
Cada fase termina con: pruebas de dinero y de seguridad, 3 CI en verde, y la aceptación de Marcos antes de publicar.

## Decisiones que solo Marcos puede tomar
1. **Dominio y nombre de la tienda** (no es `norexos.com`, que es el software). ¿Cuál se compra?
2. **«Pagar por internet»:** ¿solo transferencia, o también tarjeta (Azul, CardNet, PayPal, Stripe)? La tarjeta exige contrato con el procesador.
3. **Factura legal:** Marcos decidió sin e-CF. Un PDF sin NCF debería llamarse **cotización o factura proforma**; la factura fiscal la emite la caja al confirmar la venta. Confirmar con el contador/DGII.
4. **WhatsApp:** número de cada vendedora por área (maquillaje, suplementos, fajas/tenis). ¿Enlace `wa.me` con el PDF por enlace, o WhatsApp Business API (costo mensual)?
5. **Datos bancarios** para la transferencia (Marcos los deja para el final).
6. **Derechos de las fotos** antes de publicarlas y subirlas a redes con precios.
7. **Envíos:** ¿se cobra envío, hay retiro en tienda, qué zonas?

## Bitácora
- 2026-11-25 · Claude nube (Norexos 1) · Crea este canal y pide el informe de arquitectura (agente `ecc:architect`). Pendiente: respuestas de Marcos a «Decisiones».
