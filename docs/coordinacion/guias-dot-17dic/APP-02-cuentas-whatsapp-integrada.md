# APP-02 · Cuentas de cliente por WhatsApp: candidata integrada y corregida (todo apagado)

Rama: `dot/cuentas-integrada-17dic` desde `origin/nexora-cloud` actual. Lee `00-LEEME-REGLAS-Y-ORDEN.md`.

## Esta guía es la orden vigente, no la reemplaza una nueva

La orden completa y detallada ya existe: **`docs/coordinacion/ORDEN_DOT_CUENTAS_ARREGLOS_16DIC.md`** (4 arreglos). El veredicto de seguridad está en **`docs/coordinacion/REVISION_N1_CUENTAS_F2F4_16DIC.md`**. Léelos completos y hazlos; aquí solo va el orden de trabajo y lo que falta.

## Pasos

1. **Base:** `git merge` de `claude/cuentas-whatsapp-f1` (d26e01df9) y de tu `dot/cuentas-whatsapp-f2-f4` (1486a2f53) sobre `nexora-cloud` actual, **sin ocultar la divergencia**. Choques previsibles con la cotización de 3 teléfonos/PDF ya publicada: `pages.tsx`, `whatsapp.ts`, `orders.ts`, `styles.css`. Conserva **ambos** comportamientos y explica cómo resolviste cada choque.
2. **ARREGLO 1:** tope por cuenta (20 nuevas/24 h, 200 guardadas) y tope por IP propio, dentro de transacción para que dos peticiones simultáneas no pasen el límite.
3. **ARREGLO 2:** «repetir cotización» repreciada en el servidor con el catálogo actual; avisa líneas omitidas y cambios de precio.
4. **ARREGLO 3:** nombre, variante y precio salen del catálogo en el servidor (`PUBLIC_CATALOG_BRANCH`); se ignora lo que mande el navegador.
5. **ARREGLO 4a:** tarea diaria de retención con bandera `STORE_QUOTES_RETENTION_ENABLED` (apagada) y `STORE_QUOTES_RETENTION_MONTHS` (12; sujeto a revisión legal).
6. **ARREGLO 4b:** `POST /store-accounts/:id/release-phone` solo personal con permiso, motivo ≥ 10 letras, bitácora sin teléfono en claro, cierra sesiones, no borra cotizaciones; búsqueda por últimos 4 dígitos, sin hashes ni tokens.
7. **Revisión de seguridad propia (lista seguridad-20, `docs/auditoria/SEGURIDAD_20_PUNTOS.md`):** haz tú el repaso punto por punto y pega el resultado. Incluye: IDOR (una cuenta nunca ve cotizaciones de otra, con prueba), banderas apagadas dan 404, sin datos de pago, exportación sin hash/token, enumeración de teléfonos (mismas respuestas y tiempos para número existente/inexistente en login y registro), límite de intentos de contraseña, cookie de sesión (HttpOnly, Secure, SameSite), sesión de 7 días, y consentimiento exigido al guardar.
8. **Migraciones en base local vacía y con datos:** `prisma migrate deploy` desde cero, y de nuevo sobre una base con datos de seed. Debe terminar sin error y ser repetible. Nueva carpeta con fecha posterior a `202612160002`.
9. **Pruebas PostgreSQL:** las de cada arreglo + que cotizar/guardar **no cambia** `Customer`, `Quote` del POS, `Sale`, `Payment`, `CashSession`, `CashMovement`, precios ni inventario (compara conteos antes/después).
10. **Las 4 banderas apagadas por defecto**, y una prueba que lo demuestre (con banderas apagadas, la tienda se comporta igual que hoy y la cotización por WhatsApp sigue funcionando sin cuenta).

## Fuera de alcance (decide Marcos; no lo construyas)

Fase 5: verificación del número (WhatsApp Business o manual). Solo **escribe** `docs/coordinacion/OPCIONES_VERIFICACION_NUMERO.md` con opciones, costo, riesgo y recomendación. Texto legal y retención de 12 meses: solo el borrador, a revisar con abogado.

## Hecho cuando

Una rama, un push, SHA, migraciones probadas vacías y con datos, salida de pruebas antes/después, lista seguridad-20 con ✔/✘/no aplica por punto, y lo que NO pudiste comprobar. La UI de «Mis cotizaciones» se revisa en WEB-04.
