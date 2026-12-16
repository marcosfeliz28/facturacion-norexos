# Revisión de Norexos 1 · Cuentas por WhatsApp F2–F4 (candidata Dot 1486a2f53) · 16-dic-2026

**Alcance de mi revisión (honesto):** leí el diff completo de la API (`store-accounts.ts`, `store-account-core.ts`, `loyalty.ts`), la migración `202612160002_store_quotes` y el contrato de rutas. **No** leí a fondo la UI de la tienda (`cuenta.tsx`, `cotizaciones-guardadas.tsx`, `orders.ts`), no ejecuté las pruebas de Dot y el revisor de seguridad automático no pudo correr (bloqueado por la política del checkout). No toqué producción.

## Veredicto
**NO activar banderas en producción todavía.** Se puede integrar y desplegar con las **cuatro banderas apagadas**. La activación pública queda detenida por los puntos 1–3 de abajo y por la Fase 5 (verificación del número).

## Bien (verificado en el código)
- **IDOR:** todas las rutas de cotizaciones toman `accountId` de la sesión (`this.session(req)`), nunca del cuerpo ni de la URL; las consultas filtran por `accountId` y `tenantId`; `:id` se valida como UUID y da 404 si no es de la cuenta.
- **Banderas:** `quotesOnly()` / `privacyOnly()` dan 404 si están apagadas.
- **Total:** el servidor recalcula el total en centavos desde las líneas y rechaza si no coincide; se guarda el total calculado por el servidor.
- **Migración aditiva:** columnas con `IF NOT EXISTS`, tablas nuevas, CHECK de área/cantidad/precio, FK con cascada, índice único (tenant, número), RLS con política de tenant. No toca Customer, Quote del POS, Sale, Payment, CashSession ni inventario.
- **Sin datos de pago.** Exportación sin hash ni tokens. Sesión de 7 días. Consentimiento con texto, versión y fecha; guardar exige consentimiento cuando la privacidad está encendida.
- **Número de pedido** generado en el servidor con reintento ante choque (hasta 20 intentos).

## Hallazgos
**Importantes (arreglar antes de encender):**
1. **Sin tope por cuenta al guardar cotizaciones.** Solo existe el tope por IP genérico del guard (300). Una cuenta puede crear cotizaciones sin límite (hasta 50 líneas cada una) y llenar la base. Falta: tope diario por cuenta y un máximo total de cotizaciones guardadas (p. ej. 200), con error claro; el listado ya corta en 100.
2. **«Repetir cotización» guarda los precios viejos.** `repeatQuote` crea una cotización nueva con los precios unitarios antiguos. Si el precio cambió, el cliente ve (y el WhatsApp puede mandar) un precio desactualizado. Debe repreciar con el catálogo actual (o avisar y pedir confirmar) antes de guardar.
3. **Precios y nombres vienen del cliente sin verificar** contra el catálogo (solo se valida la suma). Para el historial propio no afecta dinero, pero un cliente puede guardar datos falsos. Mínimo: validar que `variantId` exista y tome nombre/precio del catálogo en el servidor, o marcar claramente que es el historial del cliente.

**Menores:**
4. La retención de 12 meses es solo una columna/constante; **no hay borrado automático** (Dot lo declara). No prometer retención en el texto legal hasta que exista y un abogado confirme.
5. Sin cola de saneamiento del teléfono ni herramienta de gerencia para **liberar un número** (F5). Sin eso, quien registre primero un WhatsApp ajeno se queda con la cuenta y la dueña real queda bloqueada.
6. `consentText` se guarda copiado en cada cotización (correcto para prueba legal, pero duplica texto).

## Respuestas a las 4 preguntas de Dot
1. **¿Se puede habilitar F2–F4 sin F5?** No de forma pública. Con F5 ausente el riesgo (toma de cuenta por primer registro y cuenta irrecuperable) se mantiene; el contenido expuesto sería líneas y totales de cotizaciones (sin pagos), riesgo de privacidad moderado, no de dinero. Mantener las cuatro banderas apagadas hasta resolver 1–3, una **herramienta de liberación de número por gerencia** y el texto legal. Un piloto muy acotado es decisión de Marcos, no mía.
2. **Secuencia propuesta:** (a) publicar primero la tienda con cotización/fotos y el paquete POS en curso; (b) Dot rehace una **candidata integrada nueva desde nexora-cloud actual** con F1+B (resolverá choques en `pages.tsx`, `orders.ts` y `whatsapp.ts` con la cotización de 3 teléfonos/PDF), con los arreglos 1–3; (c) pruebas PostgreSQL aisladas, cero cambios a Caja/ventas/pagos/inventario/precios; (d) **3 CI sobre ese SHA exacto**; (e) desplegar el API compartido con las banderas apagadas; (f) humo (salud, `/api/public/accounts/me` da 404 apagado, tienda igual que antes); (g) solo entonces, con mi revisión y el «listo» de Marcos, activar API+UI juntas.
3. **¿Desplegar el API reinicia cajas/sesiones?** Sí, el API se reinicia (unos 30–60 s) y las peticiones en curso fallan; los tokens de sesión (15 min) y la renovación siguen válidos, pero una venta a mitad puede fallar. Ventana segura: **0 cajas abiertas** (hoy cerradas hasta ~9 a. m. y después del cierre ~6 p. m.). La migración es aditiva y corre al arrancar.
4. **Rollback:** de acuerdo: apagar banderas UI y API primero; volver el artefacto si hace falta; **no** bajar ni borrar tablas/columnas aditivas en caliente; verificar salud y que Caja/POS no cambiaron. Ojo: volver a un API anterior a F1 puede chocar con el nuevo índice único de `phoneKey` si ya hay cuentas por teléfono; por eso F1 también se despliega apagada.
