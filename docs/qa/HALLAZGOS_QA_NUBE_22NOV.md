# Hallazgos QA de la nube (22-nov-2026) — para ChatGPT

Copia local de producto-nexora 81f4111c, API en modo producto. Solo reporte: ChatGPT arregla en rama chatgpt-nube/qa-arreglos desde producto-nexora; Claude nube audita. Cada arreglo lleva su prueba.

## Ronda 1 (confirmados)

1. **Media** — Varios inicios de sesión a la vez congelan la API unos 3 s (bcryptjs síncrono, apps/api/src/auth.ts).
2. **Baja** — Cuerpo JSON demasiado grande responde 500 en vez de 413 (apps/api/src/common.ts).
3. **Baja** — POST /api/auth/refresh da 400 al cargar sin sesión (app.ts:211, App.tsx:1201).

## Ronda 2

| Área | Casos |
|---|---|
| caja | 30 |
| inventario | 3589 |
| aislamiento | 8647 |
| reportes | 2730 |
| seguridad | 4882 |
| pantallas | 898 |
| recorrido | 1298 |
| registro | 1005 |

### 4. MEDIA — La recepción de una orden de compra acepta cantidades con decimales en productos que se venden por unidad
- Área: inventario. Ruta: POST /api/purchase-orders/:id/receive
- Pasos: Empresa qa-inventario-r2-0, con sesión iniciada en un equipo aprobado (login con terminal y luego POST /api/terminals/register). 1) POST /api/products con unit:'unidad' y una variante de precio 100 y costo 10: responde 201 con soldByUnit:true. 2) POST /api/purchase-orders con items [{variantId, qty:1.5, unitCost:10}]: responde 400 «se vende por unidad: usa unidades enteras». 3) POST /api/purchase-orders con qty:3: responde 201. 4) POST /api/purchase-orders/:id/receive con {operationId, freight:0, otherCosts:0, allocation:'value', items:[{itemId, qty:1.5}]}: responde 201. 5) GET /api/products/:id: stock = 1.5. 6) POST /api/inventory/adjustments con qty -0.5: responde 400 (solo acepta enteros). Script de reproducción: /tmp/qa/inventario2/verif-recv-frac.mjs; la corrección por conteo está en /tmp/qa/inventario2/verif-recv-frac2.mjs.
- Esperado: 400 «se vende por unidad: usa unidades enteras», igual que al crear la orden de compra, en un ajuste, en un conteo, en una entrada de mercancía o en una venta.
- Obtenido: 201: la existencia queda en 1.5 unidades de un producto que solo se vende entero. El costo queda en orden (1.5 × 10 = 15). Lo que dice el reporte original sobre que no se puede corregir es falso en parte: un ajuste de -0.5 se rechaza, pero un conteo con counted:1 y su aplicación (POST /api/inventory/counts y luego /counts/:id/apply) lo deja otra vez en 1. Por eso baje la gravedad de alta a media.
- Causa: apps/api/src/inventory.ts, receive() (línea 1165 en adelante): valida qty con countedQty() y revisa que no pase de lo pendiente, pero nunca llama a assertWholeUnits(...). Las otras rutas que mueven mercancía sí lo llaman: crear orden de compra (inventory.ts:1108), ajustes (775), conteos (1662), entradas y salidas (merchandise.ts:416), ventas, traspasos (warehouses.ts:163) y admin.ts:845. En la recepción la variante se obtiene de la línea de la orden (ordered.variantId), así que el chequeo de la orden no cubre la cantidad que se recibe.
- Propuesta: En receive(), después de armar `lines` (que ya trae variantId), y también antes de la transacción si se resuelven las variantes, llamar a `await assertWholeUnits(tx, actor.branchId, lines.map(l => ({ variantId: l.variantId, qty: d(l.qty).plus(l.damagedQty ?? 0).toNumber() })))`, o validar qty y damagedQty por separado. Agregar una prueba: recibir 1.5 de un producto por unidad responde 400.

### 5. MEDIA — Estado de resultados: la etiqueta dice «ventas sin ITBIS − costo», pero el monto es ventas con ITBIS − costo, así que el reporte no cuadra consigo mismo
- Área: reportes. Ruta: reports.ts:642-649, 1159-1163
- Pasos: Empresa qa-reportes-r2-0, token de la dueña. GET /api/reports/income-statement?from=2026-11-22&to=2026-11-22 da las filas «Ventas sin ITBIS» 111407.67, «Costo de lo vendido» 64311 y «Ganancia bruta (ventas sin ITBIS − costo)» 52983.34. GET /api/dashboard/summary del mismo día da revenue 117294.34, netSales 111407.67, tax 5886.67 y grossProfit 52983.34.
- Esperado: La etiqueta y la fila de ventas deben coincidir con la fórmula. Según la regla de la dueña (margen sin restar ITBIS), la ganancia bruta es ventas con ITBIS − costo. Entonces el estado debe mostrar «Ventas con ITBIS» 117294.34 (o una fila de ITBIS) y la etiqueta «Ganancia bruta (ventas con ITBIS − costo)». Así 117294.34 − 64311 = 52983.34 cuadra a la vista.
- Obtenido: La pantalla muestra 111407.67 − 64311 = 52983.34, una resta que no da (le faltan los 5886.67 de ITBIS). El número sí sigue la regla de la dueña; el error está en la etiqueta y en la fila de ventas, que se contradicen con él. No se debe cambiar el monto a 47096.67 (eso restaría el ITBIS, contra la regla) sin que la dueña lo confirme.
- Causa: apps/api/src/reports.ts: el dashboard calcula grossProfit y profit como revenue − cost (líneas ~642-649, con el comentario «ventas con ITBIS − costo»). El estado de resultados (~1159-1163) pone en su primera fila summary.netSales (sin ITBIS) y una etiqueta que dice «ventas sin ITBIS − costo».
- Propuesta: En reports.ts (income-statement), cambiar la primera fila a { Concepto: "Ventas con ITBIS", Monto: summary.revenue } (o dejar ventas sin ITBIS y agregar una fila «ITBIS» con summary.tax), y la etiqueta a «Ganancia bruta (ventas con ITBIS − costo)». No tocar la fórmula.

### 6. MEDIA — Venta neta de un mismo día difiere 1 centavo según el reporte (117294.33 contra 117294.34) cuando hay devoluciones parciales
- Área: reportes. Ruta: reportes/ventas.ts:12-19; reportes/dinero.ts:176-216; reports.ts (dashboard/summary, línea 763)
- Pasos: Empresa qa-reportes-r2-0, token de la dueña, from=to=2026-11-22. GET /api/dashboard/summary da revenue 117294.34. GET /api/reports/formas-pago-mes da Total 117294.34. GET /api/reports/ticket-promedio da en la fila «Día» Ventas netas 117294.33, y ventas-por-hora, margen-por-producto y utilidad-bruta-por-mes suman 117294.33. Script: /tmp/qa/reportes2/verif/cents.mjs y v2.mjs.
- Esperado: El mismo total de venta neta al centavo en todos los reportes del período (regla: todos los totales cuadran al centavo).
- Obtenido: Dos valores calculados en el servidor para el mismo día, 117294.34 (dashboard y formas-pago-mes) y 117294.33 (ticket-promedio y los reportes por línea). La suma exacta prorrateada da 117294.3333. Además, ranking-cajeras y margen-por-cajera redondean cada fila, y la suma de las filas da .34.
- Causa: apps/api/src/reportes/ventas.ts:12 descuenta la devolución prorrateando la línea, NET = i."lineTotal" * (1 - i."returnedQty" / i.qty). En una devolución parcial eso deja fracciones de centavo (por ejemplo 2/3 de la línea). El dashboard (reports.ts) y formas-pago-mes (reportes/dinero.ts) restan en cambio los montos guardados y redondeados de SaleReturn y Payment. Hay dos bases distintas para la misma cifra.
- Propuesta: Usar una sola base. Lo mínimo es redondear a centavos el monto devuelto de cada línea igual que se guarda en SaleReturn: NET = i."lineTotal" - ROUND(i."lineTotal" * i."returnedQty" / i.qty, 2). Mejor aún, calcular la venta neta por factura como s.total − SUM(SaleReturn.total) en el CTE f de ventas.ts y en las consultas de margen. Aplicar lo mismo en reports.ts:477/763 y en dinero.ts (formas-pago-categoria).

### 7. BAJA — Cuenta de crédito muestra un saldo que no se puede cobrar mientras hay una transferencia por verificar, y el error no lo explica
- Área: reportes. Ruta: sales.ts:5217-5235, 4586-4657
- Pasos: Empresa qa-reportes-r2-0, token de la dueña con terminal registrado y aprobado (POST /api/terminals/register y luego /approve). GET /api/credit-accounts/c7e639c1-8fb1-4bea-af20-369f8fbd8504 da balance 50; la venta f2159b30… tiene saldo 50 y un pago transfer 50 en pending_verification. POST /api/sales/f2159b30-0123-4b35-b336-5d20ceef2ccf/credit-collections con lines [{amount:50,method:'transfer',reference,ownerConfirmed:true}] da 400. Con amount 0.01 también da 400.
- Esperado: Que el saldo mostrado sea lo que se puede cobrar (saldo − transferencias por verificar), o que el mensaje diga que hay una transferencia de 50 pendiente de verificar que reserva ese saldo.
- Obtenido: El saldo mostrado es 50, pero no se puede cobrar ni 0.01, y el mensaje genérico es «El cobro supera el saldo pendiente.». El bloqueo es correcto: evita cobrar dos veces lo mismo. El problema es de claridad, no de dinero.
- Causa: apps/api/src/sales.ts:5217-5235: el máximo cobrable es creditBalance − SUM(pagos installment en pending_verification). En cambio, creditStatementData (~4586-4657) y GET /credit-accounts (~4506) devuelven creditBalance sin descontar lo pendiente.
- Propuesta: En sales.ts:5232, cuando pending._sum.amount > 0, usar un mensaje como «Hay RD$X en transferencias por verificar; lo máximo que se puede cobrar ahora es RD$Y.». Opcionalmente, devolver pendingVerification (y el saldo cobrable) por venta en creditStatementData para que la web lo muestre.

### 8. BAJA — Gasto con categoría inexistente responde 409 «regla de integridad (desconocida)» en vez de 400/404
- Área: reportes. Ruta: admin.ts:724-790
- Pasos: Token de la dueña de qa-reportes-r2-0. POST /api/expenses {categoryId:'00000000-0000-4000-8000-000000000000', amount:10, method:'cash', description:'QA verif'} da 409 CONSTRAINT_VIOLATION. Con el id de una categoría de otra empresa (creada en qa-reportes-r2-1) también da 409, y no se crea nada: no hay fuga entre empresas.
- Esperado: 400 o 404 «Categoría de gasto no encontrada».
- Obtenido: 409 «Este registro no cumple una regla de integridad de la base de datos (desconocida)… pide a soporte…», que es la violación de clave foránea sin traducir.
- Causa: apps/api/src/admin.ts:724-790: POST /expenses valida solo el formato UUID de categoryId y llama a tx.expense.create sin comprobar antes que la categoría exista en la empresa.
- Propuesta: Dentro de la transacción, antes del create: if (!(await tx.expenseCategory.findFirst({ where: { id: data.categoryId }, select: { id: true } }))) notFound/bad("Categoría de gasto no encontrada.").

### 9. MEDIA — Byte NUL en campos de texto responde 503 DB_UNAVAILABLE («no pudo comprobar tu sesión») en vez de 400
- Área: seguridad. Ruta: POST /api/customers (name, notes, phone), POST /api/categories, /api/brands, /api/suppliers (name)
- Pasos: 1) POST /api/auth/login con x-tenant-id: qa-seguridad-r2-0 y la dueña. 2) POST /api/customers con Bearer y cuerpo {"name":"QA verif nul \u0000 0"}, 3 veces. 3) Lo mismo con NUL en notes y en phone, y con {"name":"QA cat \u0000"} en /categories, /brands y /suppliers. 4) Control: POST /api/customers con un nombre sin NUL. 5) GET /api/auth/me.
- Esperado: 400 con un mensaje de validación del campo (texto con carácter no permitido).
- Obtenido: 503 {"code":"DB_UNAVAILABLE","message":"El servidor está ocupado y no pudo comprobar tu sesión..."} con Retry-After: 5, en 3 de 3 intentos y en todas las variantes. El control da 201 y /auth/me sigue en 200 (la sesión no se toca). En una búsqueda GET ?search=a%00b responde 200.
- Causa: Postgres rechaza 0x00 en text (SQLSTATE 22021). Prisma lo entrega como PrismaClientUnknownRequestError. apps/api/src/database-errors.ts mete ese nombre en UNAVAILABLE_NAMES, así que isDatabaseUnavailable() devuelve true. Luego el filtro global de apps/api/src/common.ts (cerca de la línea 992) lo convierte en 503 DB_UNAVAILABLE y además lo manda al monitor como error 5xx (captureApiException). Ningún esquema zod ni middleware quita ni rechaza el U+0000. Riesgo extra: la web trata el 503 como «sin conexión» y reintenta, así que un dato con NUL se reintenta en bucle en vez de mostrar el error al usuario.
- Propuesta: Mínimo: en el filtro de common.ts, antes de la rama isDatabaseUnavailable, responder 400 «El texto contiene caracteres no permitidos» cuando el mensaje del error contiene 22021 o «invalid byte sequence» (o excluir ese caso dentro de isDatabaseUnavailable). Mejor todavía: rechazar con 400 los cuerpos JSON que traen \u0000 en un middleware de app.ts, antes de llegar a Prisma.

### 10. BAJA — Respuestas autenticadas con datos sensibles sin Cache-Control: no-store
- Área: seguridad. Ruta: GET /api/customers, /api/users, /api/settings, /api/sales, /api/auth/me
- Pasos: GET a cada ruta con Bearer válido de qa-seguridad-r2-0 y x-tenant-id; mirar la cabecera Cache-Control.
- Esperado: Cache-Control: no-store (o private, no-store), como ya tienen las exportaciones, MCP y los reportes.
- Obtenido: Las 5 responden 200 sin ninguna cabecera Cache-Control.
- Causa: main.ts usa helmet(), que no pone Cache-Control. Solo algunos controladores la ponen a mano (gv.ts:478, income-report.ts:315, tenant-export.ts:325, admin.ts:1208/1399, mcp.ts). No hay un valor por defecto para /api. El impacto real es bajo: un caché compartido no guarda respuestas a peticiones con Authorization, pero el caché privado del navegador sí puede guardarlas en un equipo de caja compartido.
- Propuesta: Agregar en main.ts un middleware para /api que haga res.setHeader('Cache-Control','no-store') cuando la respuesta todavía no tiene esa cabecera.

### 11. BAJA — Esquema 'bearer'/'BEARER' (sin respetar mayúsculas de 'Bearer') rechazado con 400 «Falta el contexto de empresa»
- Área: seguridad. Ruta: GET /api/auth/me (cualquier ruta autenticada)
- Pasos: GET /api/auth/me con x-tenant-id: qa-seguridad-r2-0 y Authorization: 'bearer <token válido>'; repetir con 'BEARER <token>'; control con 'Bearer <token>'.
- Esperado: 200: el esquema no distingue mayúsculas (RFC 7235).
- Obtenido: 400 {"message":"Falta el contexto de empresa."} con 'bearer' y con 'BEARER'; 200 con 'Bearer'.
- Causa: apps/api/src/tenant-context.ts:49 busca la empresa con /^Bearer ([^.]+)\.([^.]+)\./, que distingue mayúsculas. Sin esa coincidencia y con PRODUCT_TENANCY=required, devuelve null y el middleware responde 400. AuthGuard (common.ts:781) y auth.ts:825 también usan replace(/^Bearer /) sensible a mayúsculas. La web propia siempre manda 'Bearer', así que solo afecta a clientes de terceros.
- Propuesta: Agregar la bandera i a esas tres expresiones: /^Bearer .../i en tenant-context.ts:49 y replace(/^Bearer /i, '') en common.ts:781 y auth.ts:825.

### 12. BAJA — A 390 px la barra superior corta el nombre de la pantalla actual a una letra («Mi tienda / v…»)
- Área: pantallas. Ruta: Todas las pantallas del panel (Ventas, Caja, Productos, Solicitudes de anulación...) en 390x844
- Pasos: 1) Navegador de 390x844, tema claro, deviceScaleFactor 1, español. 2) Entrar con qa-pantallas-r2-0. 3) Abrir el menú móvil (.mobile-menu) y pulsar cualquier pantalla, por ejemplo Ventas. 4) Mirar la barra superior. Script: /tmp/qa/pantallas2/verif/bc390.js. Captura: /tmp/qa/pantallas2/verif/ventas390.png
- Esperado: El nombre de la pantalla actual se lee completo, o se corta poco, sin quedar en una sola letra.
- Obtenido: Se ve «Mi tienda / v…». El .breadcrumb mide clientWidth 111 px (el .topbar-left mide 161 px y la derecha, con conexión, tema, ayuda y cuenta, 175 px fijos), pero su scrollWidth va de 112 (Caja) a 207 (Solicitudes de anulación). Pasa en las 20 pantallas que medí: «Mi tienda /» ocupa unos 90 px y al nombre real le quedan unos 20.
- Causa: apps/web/src/styles.css: el prefijo .breadcrumb-root («Mi tienda /») solo se oculta en @media (max-width: 360px) (hacia la línea 4516). Entre 361 y 480 px sigue visible y llena casi todo el espacio que deja .topbar-right (flex-shrink:0). Como .breadcrumb tiene overflow:hidden y text-overflow:ellipsis (líneas 781-788), lo que se corta es el <strong> con el nombre de la pantalla. La regla «Orden 99» de max-width 480px (hacia la línea 8856) oculta .breadcrumb-parent, una clase que App.tsx (líneas 1633-1645) no usa: el marcado usa .breadcrumb-root, así que esa regla no tiene efecto.
- Propuesta: Un cambio de una línea en styles.css. En el bloque @media (max-width: 480px) de la «Orden 99», ocultar también el prefijo real: `.breadcrumb .breadcrumb-root { display: none; }` (o cambiar el selector .breadcrumb-parent por .breadcrumb-root). Así a 390 px el <strong> tiene unos 111 px, que alcanzan para casi todos los nombres; «Solicitudes de anulación» (117 px) se cortaría solo al final. Es CSS de diseño, sin efecto en caja ni en datos.

### 13. BAJA — POST /api/products acepta variantes con precio 0 y costo mayor que 1 000 000
- Área: recorrido. Ruta: POST /api/products
- Pasos: Admin de qa-recorrido-r2-1. POST /api/products {name, sku, categoryId válido, variants:[{sku, barcode, attributes:{}, price:0, costAvg:0}]} -> 201. Repetir con price:0.01, costAvg:1000001 -> 201. (Control: price 100, costAvg 99 -> 201.) Reproducido el 22-nov en 127.0.0.1:3101. Ojo: sin 'sku' a nivel de producto da 400 «SKU es obligatorio», los pasos originales lo omitían.
- Esperado: Precio de venta > 0 y costo dentro del tope de costo del sistema (cost = moneyAmount(1000000)).
- Obtenido: 201 en los dos casos. El producto con precio 0 queda guardado pero no se puede vender (la venta lo bloquea con 400 «total RD$ 0»). No hay impacto de dinero porque caja frena los totales en 0. Por eso queda en baja y no en media.
- Causa: apps/api/src/catalog.ts:176-182 variantSchema usa price: amount y costAvg: amount. amount = moneyAmount(100000000, true) en apps/api/src/common.ts:363, con allowZero=true (nonnegative) y tope de 100M. Ya existe cost = moneyAmount(1000000) (common.ts:364) pero no se usa aquí. Lo mismo pasa en el generador de variantes (catalog.ts:467-468).
- Propuesta: En variantSchema y en catalog.ts:467-468: price: moneyAmount(100000000) (positivo, sin allowZero) y costAvg: cost. Antes conviene confirmar que ningún flujo (por ejemplo regalos o servicios) necesite guardar precio 0 a propósito.

### 14. BAJA — En celular, el flotante «Pregúntale a Norexos» tapa la mitad derecha de «Saltar por ahora» en Primeros pasos al cargar la pantalla
- Área: recorrido. Ruta: Web #onboarding (Primeros pasos), vista 390x844
- Pasos: Playwright, viewport 390x844, deviceScaleFactor 1. Login en la web como admin de qa-recorrido-r2-2 y luego ir a #onboarding. Medir los botones sin hacer scroll. Llamar a elementFromPoint en el borde derecho de Saltar.
- Esperado: Saltar visible y tocable sin que lo tape el flotante.
- Obtenido: Saltar ocupa x 31-359, y 723-771. El flotante ocupa x 171-374, y 708-756. elementFromPoint en el lado derecho de Saltar devuelve «Pregúntale a Norexos», y el texto «Saltar por ahora» queda tapado (captura /tmp/qa/recorrido2/verif/ob-390.png). Con scroll al fondo, Saltar sube a y 539-587 y queda libre. En 1366x768 no se tapan. Queda en baja porque se resuelve con scroll y la mitad izquierda sí responde.
- Causa: apps/web/src/Assistant.css: .assistant-launcher es fixed abajo a la derecha. Sus reglas para celular (líneas ~377-396) lo suben o lo esconden cuando hay barras de mercancía o caja, pero no cuando está la página de onboarding (apps/web/src/Onboarding.tsx:189-192, footer.wizard-nav al final del contenido).
- Propuesta: Agregar en Assistant.css, dentro del media query de celular, body:has(.wizard-nav) .assistant-launcher { display:none } (o subirlo como ya se hace con .goods-mobile-bar). Otra opción: darle padding-bottom al contenedor del wizard igual a la altura del flotante.

### 15. BAJA — En celular, los enlaces de secciones de /venta/ miden 19 px de alto (menos de 24 px)
- Área: recorrido. Ruta: GET /venta/ (barra de secciones, celular)
- Pasos: Playwright, viewport 390x844. GET http://127.0.0.1:4273/venta/ y medir getBoundingClientRect de los a de .desktop-nav.
- Esperado: Área táctil de al menos 24x24 px.
- Obtenido: Planes 40.4x19.1, Paquetes IA 71.9x19.1, Pagos 37.2x19.1, Preguntas 61.8x19.1, Contacto 55.2x19.1 (top 48). El ancho alcanza; solo falta altura. Están separados 17.6 px en horizontal, así que el impacto real es menor.
- Causa: apps/web/public/venta/venta.css:1112-1133 (@media max-width 831px): .desktop-nav usa font-size 0.77rem y los a no tienen padding ni min-height.
- Propuesta: En ese media query: .desktop-nav a { flex:0 0 auto; display:inline-flex; align-items:center; min-height:24px; } (o padding-block: 0.25rem).

### 16. BAJA — El inicio de sesión con el campo email rechaza un correo con espacios al inicio o al final, mientras el campo login sí los recorta
- Área: registro. Ruta: POST /api/auth/login
- Pasos: POST /api/auth/login con x-tenant-id: qa-registro-r2-0 y cuerpo {"email":"  qa-registro-r2-0@example.test  ","password":"<clave correcta>"}. Lo reproduje una vez y respondió 400. El mismo correo sin espacios entra con 201.
- Esperado: Que recorte los espacios igual que el campo login y entre con 201.
- Obtenido: 400 {"message":"Revisa los campos: correo tiene un formato inválido."}
- Causa: apps/api/src/auth.ts, línea 452: `email: z.string().email().optional()` no lleva .trim(). En cambio, login (línea 450) usa z.string().trim(). El .trim() de la línea 462 llega tarde, porque zod ya rechazó el correo. Impacto real bajo: la web (apps/web/src/App.tsx:626-633) manda el campo login, no email. El campo email solo lo usan, por compatibilidad, los instaladores y las sesiones antiguas.
- Propuesta: En auth.ts:452 cambiar a `email: z.string().trim().email().optional()`.

### 17. BAJA — Una clave de más de 72 bytes se rechaza con el mensaje genérico de la política, que no dice la causa
- Área: registro. Ruta: POST /api/users/:id/reset-password (y las rutas de cambio de clave que usan strongPasswordSchema)
- Pasos: Como administrador de qa-registro-r2-0: POST /api/users/f1d171e7-a92b-4ada-9456-a0cbabac88d4/reset-password (el gerente) con {"password": "ñ"×40 + "Aa1!"}, que son 44 caracteres y 84 bytes en UTF-8. Respondió 400 y no cambió nada.
- Esperado: Un mensaje que diga la causa real, por ejemplo «La contraseña es demasiado larga (máximo 72 bytes; las letras con tilde o ñ cuentan doble)».
- Obtenido: 400 «Usa al menos 12 caracteres e incluye mayúscula, minúscula, número y símbolo.» La clave sí cumple todo lo que dice el mensaje.
- Causa: apps/api/src/password-policy.ts: isStrongPassword (líneas 66-76) incluye la condición `Buffer.byteLength(value,'utf8') <= 72` (por el límite de bcrypt). strongPasswordSchema (~línea 101) da para cualquier falla el único mensaje STRONG_PASSWORD_MESSAGE, que no habla de la longitud máxima.
- Propuesta: En strongPasswordSchema, antes de la regla de fuerza, agregar una validación aparte: `.refine(v => Buffer.byteLength(v,'utf8') <= 72, {message: 'La contraseña es demasiado larga: máximo 72 bytes (la ñ y las letras con tilde cuentan doble).'})`. Si no, añadir el límite al texto de STRONG_PASSWORD_MESSAGE.

## Descartados (por diseño, no tocar)
- La cabecera x-tenant-id se ignora cuando hay token: la empresa sale de la firma del token. Es lo seguro.
- 400 en vez de 401 sin token (ya conocido).

## Ronda 3 (cubre lo que faltaba)
- Caja: 3,866 casos (matriz de ventas, pagos mixtos, idempotencia, concurrencia, anulaciones, devoluciones, cierre al centavo). 0 hallazgos. Nota: el descuento de cajera por debajo de 15 % se cobra y deja aviso (Decisión 4 de la dueña, 20-nov); bloquearlo sería decisión nueva.
- Aislamiento de dinero con registros reales: 14,244 peticiones en 12 pares de empresas. 0 fugas, 0 cambios en la empresa víctima.

Total de las 3 rondas: unos 41,000 casos; 17 hallazgos (5 medios, 12 bajos) más 4 visuales (V1–V4); ninguno crítico ni alto. (Corregido el 22-nov por observación de DeepSeek.)

## Visuales del Inicio (capturas de Marcos, 22-nov) — orden a ChatGPT
Detalle y entrega en `docs/coordinacion/ORDEN_VENTA_50_MEJORAS_21NOV.md` (nexora-cloud, sección «arreglos visuales del Inicio»). Rama `chatgpt-nube/inicio-visual`.

V1. **Baja** — Títulos con letras pegadas («Así van» se lee «Asívan»).
V2. **Baja** — «Alertas de inventario» sola en su fila con hueco a la derecha.
V3. **Media** — El botón flotante «Mercancía» tapa el final de las tarjetas al bajar.
V4. **Baja** — Al bajar, el contenido pasa detrás de la hora y la batería del celular (zona segura).

Ya hecho por Claude nube (rama `claude/inicio-portales`, pendiente de CI y del sí de Marcos): cada cifra del Inicio abre su desglose y se vuelve con «Volver al inicio» o atrás.

## Fase 2 y antirrobo (22-nov, noche)

### 18. ALTA — Un logo PNG dañado tumba la API para todas las empresas
- Reproducido (copia aparte, puerto 3401): la dueña de cualquier empresa sube como logo un PNG RGBA cuyo IDAT tiene el checksum zlib alterado → `POST /api/settings/logo` lo acepta (201, solo valida el tipo) → cualquier `GET /api/sales/:id/receipt.pdf` de esa empresa responde 200 y segundos después el proceso muere con `Error: incorrect data check` (Z_DATA_ERROR, sin capturar). Todas las empresas quedan sin servicio; cada recibo nuevo lo vuelve a tumbar.
- Causa: `receipt-pdf.ts` `drawLogo` envuelve `doc.image` en try/catch, pero PDFKit/png-js descomprime el alfa de forma asíncrona y el error escapa. `admin.ts` `setLogo` no valida la estructura del PNG.
- Arreglo: al subir, validar la imagen completa (inflar todos los IDAT con `zlib.inflateSync` o re-codificarla) y rechazar con 400; al dibujar, validar igual antes de `doc.image` y omitir el logo si falla. Prueba: subir el PNG dañado da 400 y un recibo con un logo dañado ya guardado no tumba la API. Script: `/tmp/qa/logo/repro.mjs` (Claude nube).

### 19. ALTA — Cobro en efectivo registrado como tarjeta (antirrobo)
- La cajera cobra en efectivo, registra la venta como tarjeta y se queda el efectivo; al cerrar declara el total de tarjeta y el lote, que nadie contrasta. El cierre cuadra.
- Causa: el total de tarjeta y el número de lote los declara la misma persona que registró las ventas; no se pide comprobante del cierre de la terminal ni se valida el código de aprobación.
- Arreglo propuesto: exigir número de lote y foto/total del cierre de la terminal al cerrar; alerta a la dueña cuando la suma de tarjeta no coincida con lo que reporte el banco (conciliación de tarjetas, como ya existe para transferencias). [DECISIÓN DUEÑA: qué exigir].

### 20. MEDIA — «Entregado» en el cierre sin quien lo reciba (antirrobo)
- Al cerrar, la cajera declara una entrega de efectivo a gerencia que nunca ocurrió; solo se valida que no supere lo contado (`packages/shared/src/index.ts:766`).
- Arreglo: la entrega queda pendiente hasta que la confirme con su PIN quien la recibe; si no se confirma en el día, alerta a la dueña.

### 21. MEDIA — El RNC/cédula del cliente no se valida (caso RC-01 de DeepSeek)
- `POST/PATCH /api/customers` acepta `legalId` «123» (`admin.ts:70`, solo `max(30)`). La regla `/^(\d{9}|\d{11})$/` existe solo en la venta.
- Arreglo: aplicar la misma regla en el esquema del cliente (con o sin guiones).

### 22. BAJA — Devolución a efectivo por gerencia sin alerta (antirrobo)
- Una gerente puede devolver a efectivo una venta en efectivo sin que vuelva el producto; queda en la bitácora y en el cuadre, pero sin alerta. Arreglo: alerta a la dueña para devoluciones a efectivo hechas por gerencia, o por encima de un monto [DECISIÓN DUEÑA: umbral].

### 23. BAJA — PIN de la dueña usado desde la caja de otra persona (antirrobo)
- Se acepta (es legítimo), pero solo queda dentro del JSON de la bitácora. Arreglo: aviso a la dueña cada vez que su PIN aprueba algo en una caja ajena.

Límite propio de todo punto de venta (no es un error): la venta que nunca se registra y el artículo distinto al cobrado solo los delatan los conteos de inventario. Recomendación: conteos cíclicos frecuentes.

## De los 30 robos de DeepSeek (verificados por 3 agentes contra el código)

### 24. MEDIA — Faltantes pequeños repetidos en cierres sin alerta acumulada
- Cada cierre con diferencia pide PIN de gerente y justificación, pero no hay alerta por patrón (la misma cajera con faltantes chicos varios días). `cash.ts` ~1448-1480; la alerta `cash_difference` es por sesión y por encima de `cashDifferenceLimit`.
- Arreglo: alerta a la dueña cuando la suma de faltantes de una persona en 7 días pase un monto [DECISIÓN DUEÑA: monto].

### 25. MEDIA — Recepción de compra sin conteo ciego
- Quien recibe escribe la cantidad (puede ver lo pedido) y el sistema solo valida que no pase de lo pendiente (`inventory.ts` ~1165-1290). Se puede recibir menos y firmar completo.
- Arreglo: opción de recepción ciega (no mostrar la cantidad pedida) y alerta cuando la recepción quede por debajo de lo facturado por el proveedor.

### 26. MEDIA — Pago doble a proveedor por la misma factura
- Los pagos a proveedor no se ligan a una factura u orden (`admin.ts` ~633-690); solo hay idempotencia por `operationId`.
- Arreglo: número de factura del proveedor en el pago y bloqueo (o aviso con PIN) si ya existe un pago con ese número y proveedor.

### 27. BAJA — Gastos sin doble aprobación
- Cualquier usuario con `expense:write` registra gastos en un paso (`admin.ts` ~720-790); queda en bitácora. Arreglo: aprobación de la dueña por encima de un monto [DECISIÓN DUEÑA: monto].

Correcciones a DeepSeek (los 3 verificadores coinciden): la cajera no puede cambiar el precio (#4), la tasa del dólar la fija solo la dueña y se guarda en cada pago (#14), el servidor aplica la promoción (#19), el cierre es ciego y exige conteo (#22), el NCF lo asigna el servidor (#26), devolver en efectivo una venta con tarjeta sí genera alerta alta (#7) y solo la dueña aprueba anulaciones (#1).

### 28. MEDIA — Venta sin conexión rechazada si el reloj del equipo va adelantado (caso IL-09)
- La venta sin conexión toma como fecha el `capturedAt` del equipo. `cashLock` (`sales.ts` ~558-563) la rechaza si es mayor que la hora del servidor, sin margen: con el reloj 2 s adelantado la venta cae en conflicto («no corresponde al horario de esta caja») y requiere revisión de gerencia. `local-license.ts` ya usa una tolerancia de 5 minutos para el mismo problema.
- Arreglo: tolerancia de unos minutos (como `CLOCK_TOLERANCE`) y guardar también la hora del servidor al recibirla.
