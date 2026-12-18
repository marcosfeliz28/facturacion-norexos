# Revisión de Claude · DOT-002 cuentas y cotizaciones (rama `dot/cuentas-integrada-17dic`, d37e52fa)

Revisión de solo lectura (seguridad y correctitud), 18-dic-2026. No se corrieron pruebas. Todo sigue apagado por bandera; nada de esto bloquea dejarlo apagado.

**Sin problemas graves con las banderas apagadas.** Antes de **encender el modo por teléfono** hay que resolver los puntos 1 a 3.

## Antes de encender (Dot arregla en la misma rama; N1 revisa seguridad)

1. **Número sin verificar = número robable.** `registerByPhone` (store-accounts.ts ~334-377) deja que cualquiera registre un 809/829/849 antes que su dueño; el dueño luego recibe «cuenta creada» y no pasa nada. Además, en modo teléfono, el teléfono escrito (sin verificar) en cuentas viejas de correo pasa a servir para entrar. Decisión de Marcos (18-dic): verificación a mano por ahora y cuentas apagadas. Antes de encender: código por WhatsApp/SMS, o que solo entre por teléfono la cuenta cuyo número ya fue verificado. Escríbelo en `OPCIONES_VERIFICACION_NUMERO.md` como requisito.
2. **Contraseña igual al número.** `passwordProblem(data.password)` (~337) no recibe el número; pásale la llave del teléfono (y con +1) y rechaza la contraseña que sea o contenga el número.
3. **Cuentas atrapadas al cambiar a modo teléfono.** Cuentas de correo sin verificar que tienen un número RD reciben «Confirma tu correo» (~700, ~161) pero `/verify` da 404 en modo teléfono: nunca entran y bloquean ese número. Sáltate la verificación de correo al entrar por teléfono o documenta la limpieza previa.
4. **Registro por correo revela qué correos tienen cuenta** cuando la privacidad está encendida: un correo verificado se salta `consentData()` (~322-330) y responde 202; uno nuevo sin consentimiento responde 400. Llama `consentData` una vez antes de buscar `existing`, como ya hace `registerByPhone`.
5. **Carrera con el mismo teléfono en registros por correo** (~265-321): el chequeo `taken` va antes de escribir; un P2002 por `phoneKey` se trata como correo duplicado (dice «enviado» y no crea nada) y en el camino de actualizar da 500. Reintenta con `phoneKey: null` si el P2002 es por `phoneKey`.
6. **Liberación por el personal** (store-account-staff.ts ~57-108): solo muestra id y fecha; sin una verificación aparte de quién reclama, se puede engañar al administrador. La fila liberada conserva su clave y cotizaciones sin acceso. Pide verificación fuera del sistema antes de liberar y borra o anonimiza lo liberado sin correo.

## Menores

7. `phoneKey` toma los últimos 10 dígitos de cualquier texto con 10 o más (store-account-core.ts ~29-37): `+44 8095550107` cae en la cuenta de `8095550107`. Acepta solo 10 dígitos, o 11 empezando por 1.
8. El mismo producto puede repetirse en una cotización y saltarse el límite de 99 por línea; también duplica llaves en React. Rechaza o une `variantId` repetidos en el esquema.
9. La tienda guarda la cotización antes de comprobar que WhatsApp está configurado (`orders.ts`, `submitQuote`): cada reintento gasta del límite de 20 en 24 h.
10. `GET /quotes` devuelve 100 de hasta 200; las líneas de `quotes/:id` no tienen orden. Pagina o sube a 200 y ordena por id.
11. Sucursal: crear cotización exige `PUBLIC_CATALOG_BRANCH`, la retención borra por `loyaltyBranchId()` y las cuentas se crean con `LOYALTY_BRANCH_ID`. Una sola fuente, validada al arrancar.
12. `quoteNumber` usa la fecha UTC: después de las 8 p. m. en RD sale el día siguiente. Usa la zona del negocio.
13. Migración `202612160001`: `DROP INDEX` y `ADD CONSTRAINT` sin `IF EXISTS`; anota los id a los que se les quita `phoneKey` por duplicado.
14. Bloqueo de 15 min tras 5 intentos, ahora sobre un número público: cualquiera puede bloquear a otro. Prefiere límite por IP y por número.
15. El mensaje de WhatsApp sigue armado con precios del carrito del cliente pero lleva un número de cotización real; que el personal pueda buscar la cotización por número y que el mensaje diga que los precios son los de esa cotización.
16. Prueba de carrera con solo 2 peticiones en `Promise.all`: puede pasar por suerte. Más peticiones, o comprobar que falla sin el bloqueo.

## Revisado y bien

Fichas de sesión de 32 bytes guardadas como SHA-256; cierre de sesión y liberación las revocan. Sin IDOR en `/quotes`, `/quotes/:id`, `/repeat` ni `/data`. Precios solo del catálogo en vivo, total en centavos enteros. Límites 40/min por IP, 20 en 24 h y 200 por cuenta bajo bloqueo de fila real. SQL parametrizado. Rutas del personal solo para administrador, terminal aprobada y su sucursal. Banderas apagadas → 404. Sin números completos en bitácoras. `loyalty.ts` no cambia puntos ni ventas. Migraciones 0002 y 0003 aditivas e idempotentes.
