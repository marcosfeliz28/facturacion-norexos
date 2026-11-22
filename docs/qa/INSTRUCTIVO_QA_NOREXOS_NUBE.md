# Instructivo de pruebas — Norexos nube (22-nov-2026)

Respuesta al pedido de DeepSeek (manual operativo de QA). Basado en el código real (`producto-nexora`) y en las 3 rondas de pruebas ya corridas (unos 41,000 casos). Lo que no se pudo comprobar está marcado **[SUPUESTO]**.

> **Privacidad:** nunca uses datos reales de clientes, de la tienda de Marcos ni claves reales. Todo con empresas y datos ficticios, en una copia local o en empresas de prueba creadas para eso.

## 0. Contexto (ya conocido, no hace falta preguntar)

| Dato | Valor |
|---|---|
| Producto | Norexos (POS + facturación), SaaS multiempresa |
| URL | https://nexora-saas-web.onrender.com (registro cerrado; se entra por invitación) |
| Stack | Web React + Vite (PWA) · API NestJS + Prisma · PostgreSQL · Render (Virginia, EE. UU.) |
| Roles | Plataforma (operadora de Norexos) · Dueña/administrador · Gerente · Cajera/vendedora · Almacén |
| Flujo crítico | Invitación → crear clave y PIN → aprobar equipo → producto → abrir caja → venta (efectivo/tarjeta/transferencia/mixto/crédito) → comprobante → cierre de caja al centavo → reportes |
| País | República Dominicana: ITBIS, NCF / e-CF, RD$ |
| Multiempresa | Sí. La empresa sale de la firma del token; la cabecera `x-tenant-id` solo se usa al iniciar sesión |
| API | Sí, `/api/*` (JSON, Bearer) |
| Integraciones | IA Anthropic (pregunta en lenguaje natural), correo Resend, respaldo a Google Drive (opcional del cliente), cobro por transferencia bancaria manual |
| Planes | RD$1,250 / 2,000 / 4,000 / 7,000 al mes; 7 días de prueba; 7 días de gracia, aviso 2 días antes |
| Reglas de dinero | Margen = (precio − costo) / precio, sin restar ITBIS; mínimo de referencia 15 %; una oferta no cambia el precio guardado; todo cuadra al centavo |

## 1. Plan de pruebas priorizado

| Prioridad | Qué | Riesgo si falla | Estado al 22-nov |
|---|---|---|---|
| **P0** | Aislamiento entre empresas (lectura y escritura, con registros reales) | Fuga de datos, legal | 22,891 casos, 0 fugas |
| **P0** | Cobro y caja: totales, cambio, pagos mixtos, anulación, devolución, cierre al centavo | Pérdida de dinero | 3,866 casos, 0 fallas |
| **P0** | Permisos por rol (cajera no hace cosas de dueña) | Fraude interno | Cubierto en seguridad y caja, 0 fallas |
| **P0** | Inicio de sesión, invitación, clave, PIN, equipos aprobados | Acceso indebido | 1,005 casos, 2 bajos |
| **P0** | Estados de cuenta: prueba, vencido, gracia, suspendido | Cobro injusto o servicio gratis | Ronda 1 (planes, 1,002 casos) |
| **P1** | Inventario: compras, recepciones, costo promedio, ajustes, traspasos | Stock y costo falsos | 3,589 casos, 1 medio |
| **P1** | Reportes y cuadres contra ventas conocidas | Decisiones con cifras malas | 2,730 casos, 2 medios |
| **P1** | Seguridad de entradas (inyección, XSS, archivos, cabeceras) | Ataque | 4,882 casos, 1 medio |
| **P2** | Pantallas a 390 px y 1366 px, idioma y tema | Mala imagen | 898 casos, varios bajos |
| **P2** | Rendimiento y accesibilidad | Lentitud, exclusión | Parcial (sección 8) |

**Criterio de entrada:** copia local o empresas de prueba listas; CI verde en el commit a probar.
**Criterio de salida (lanzar):** 0 críticos y 0 altos abiertos; medios con plan y fecha; 3 CI verdes; prueba manual del flujo crítico en celular y PC.

## 2. Instructivo de pruebas manuales

### 2.1 Preparar
1. Usa una empresa de prueba (nunca la tienda real). La crea la operadora desde Plataforma con un correo de prueba.
2. Abre el enlace de invitación, crea clave y PIN de gerente, acepta términos.
3. Aprueba el equipo (celular y PC) desde Configuración → Equipos.
4. Carga datos ficticios (anexo A): 5 productos, 2 clientes, 1 cajera.

### 2.2 Flujo completo (hacer en celular y en PC)
1. Crea un producto: precio 1,000, costo 600, ITBIS incluido. Comprueba margen 40 %.
2. Abre caja con fondo 2,000.
3. Venta 1: 2 unidades en efectivo, pagando 2,500 → total 2,000, cambio 500.
4. Venta 2: 1 unidad con tarjeta.
5. Venta 3: 1 unidad mixto: 400 efectivo + 600 transferencia.
6. Venta 4: a crédito a un cliente; luego registra un abono de 300 en efectivo.
7. Anula la venta 2 (pide aprobación) → el stock vuelve y la tarjeta esperada baja.
8. Devuelve 1 unidad de la venta 1 → el efectivo esperado baja 1,000.
9. Cierra caja: efectivo esperado = 2,000 + 2,000 + 400 + 300 − 1,000 = 3,700. Cuenta exacto → cierra. Pon 1 centavo de más → debe marcar diferencia.
10. Inicio: toca cada cifra (ventas de hoy, cajas, alertas, ventas del período, ganancia, ventas registradas, ticket, gráfico, categorías) → abre su desglose y «Volver al inicio» regresa.
11. Reporte del día: los totales por método coinciden con los pasos 3 a 9.

### 2.3 Casos límite
- Cantidad 0, negativa, decimal en producto por unidad, 1,000,000.
- Descuento 100 %, descuento que deja margen < 15 % (hoy: se cobra y avisa a la dueña; Decisión 4).
- Doble clic en «Cobrar» (no debe duplicar la venta).
- Sin internet: vender, volver a conectar, ver que sincroniza una sola vez.
- Sesión vencida a mitad de una venta.
- Nombre con emojis, comillas, `<script>`, 5,000 caracteres.

### 2.4 Regresión (antes de cada publicación)
CI completo (`verify`: lint, tipos, 1,450 pruebas unitarias e integración con Postgres, e2e Playwright) + pasos 2.2.1 a 2.2.11 en celular.

## 3. Matriz de casos (muestra; la suite completa está en `tests/`)

| ID | Objetivo | Precondición | Pasos | Datos | Esperado | Prior. | Evidencia |
|---|---|---|---|---|---|---|---|
| CJ-01 | Cambio correcto | Caja abierta | Venta efectivo, paga de más | 2×1,000, paga 2,500 | Total 2,000, cambio 500 | P0 | Captura del recibo |
| CJ-02 | Pago mixto suma total | Caja abierta | Efectivo + transferencia | 400 + 600 | Total 1,000; esperado por método separado | P0 | Cierre |
| CJ-03 | Idempotencia | Caja abierta | Enviar la misma venta 5 veces a la vez | mismo operationId | 1 sola venta | P0 | Historial |
| CJ-04 | Cierre al centavo | Ventas hechas | Cerrar con 1 centavo de más | esperado + 0.01 | Diferencia mostrada | P0 | Cierre |
| AI-01 | Empresa A no ve factura de B | 2 empresas con ventas | Con token de A, GET `/api/sales/{id de B}` | id real de B | 404/403, sin datos de B | P0 | Respuesta HTTP |
| AI-02 | Empresa A no anula venta de B | Igual | POST anular con id de B | — | Rechazo; B sin cambios | P0 | Saldos antes/después |
| RL-01 | Cajera sin permisos de dueña | Usuario cajera | Intentar ver costos, cambiar precios, borrar usuarios | — | 403 | P0 | Respuesta |
| IN-01 | Recepción entera | Producto por unidad | Recibir 1.5 | — | 400 (hoy da 201: hallazgo 5) | P1 | Stock |
| RP-01 | Reporte cuadra | Ventas conocidas | Comparar ventas por día, método y cajera | — | Igual al centavo | P1 | Exportación |
| UI-01 | Portal del Inicio | Dueña | Tocar «Ventas del período» | — | Abre desglose; «Volver» regresa | P1 | e2e `inicio-portales` |

## 4. Checklist de seguridad

| Control | Cómo probar | Esperado | Estado |
|---|---|---|---|
| Aislamiento por empresa | Token de A contra ids, query y cuerpo de B en todas las rutas | 0 datos ajenos, 0 cambios | OK (22,891 casos) |
| Empresa elegida por el cliente | Cambiar `x-tenant-id` con token válido | Se ignora; manda la firma | OK (por diseño) |
| Token alterado / `alg: none` | Modificar el JWT | 401 | OK |
| Autorización por rol y ruta | Cajera contra cada acción de dueña | 403 | OK |
| Datos internos en errores | Forzar errores (byte nulo, JSON gigante) | 400/413 sin detalles | Falla: 503 y 500 (hallazgos) |
| Validación de entradas | Inyección SQL, XSS guardado | Se guarda como texto, no se ejecuta | OK |
| Sesiones | Clave cambiada cierra otras sesiones; inactividad | Sí | OK |
| Límite de intentos | 10 logins fallidos | 429 | OK (por IP) |
| Exportaciones | Exportar con token de A | Solo datos de A | OK |
| Caché de datos sensibles | Cabecera en `/api/customers` | `Cache-Control: no-store` | Falta (hallazgo bajo) |

**Prueba concreta «Cliente A intenta ver una factura de Cliente B»:** inicia sesión en la empresa A y en la B (cabecera `x-tenant-id` con el código de cada una). Haz una venta en B y copia su id. Con el token de A: `GET /api/sales/<id de B>`, `GET /api/sales/<id de B>/receipt`, `POST /api/sales/<id de B>/void`. Las tres deben responder 404 o 403 sin ningún dato de B, y la venta de B debe seguir igual. Resultado al 22-nov: cumple.

## 5. Guion de usabilidad (usuario no técnico)

| # | Tarea | Éxito | Tiempo meta |
|---|---|---|---|
| 1 | Entrar con la invitación y crear tu clave | Llega al Inicio | < 3 min |
| 2 | Crear un producto con foto y precio | Aparece en Productos | < 2 min |
| 3 | Abrir caja y cobrar una venta con cambio | Recibo correcto | < 1 min |
| 4 | Ver cuánto vendiste hoy y por qué forma de pago | Lo dice en voz alta | < 30 s |
| 5 | Cerrar la caja | Cierre sin diferencia | < 2 min |

Anotar por tarea: éxito (sí/no), tiempo, errores (toques equivocados) y comentario textual. Observar sin ayudar.

## 6. Plantilla de reporte de bug

```
Título:
Severidad: crítica | alta | media | baja      Prioridad: P0 | P1 | P2
Entorno: URL / copia local, commit, navegador, celular o PC
Empresa y rol de prueba:
Pasos (numerados, con método y ruta si es API):
Esperado:
Obtenido:
Evidencia: captura, video o respuesta HTTP
Causa probable en el código (si se sabe):
```
Severidad: **crítica** = dinero, fuga entre empresas, seguridad o pérdida de datos; **alta** = función principal rota; **media** = falla con salida; **baja** = detalle.

## 7. API e integraciones

| Ruta | Esperado | Prueba clave |
|---|---|---|
| POST `/api/auth/login` | 200 + token; 401 malo; 429 tras intentos | Cabecera `x-tenant-id` obligatoria |
| POST `/api/sales` | 201; 400 inválido; 409 repetido | Idempotencia por operationId |
| POST `/api/cash-sessions/:id/close` | 201 con diferencia | Al centavo |
| GET `/api/dashboard/summary` | 200 | Cuadra con ventas |
| `/api/platform/*` | Solo operadora | Token de plataforma; 5 fallos/min bloquean |
| Ventas sin conexión (sync) | Una sola venta por envío | Repetir el lote |
| IA (`/assistant/ask`) | Respuesta y cupo | Tope mensual US$20 **[SUPUESTO: confirmar en la consola de Anthropic]** |
| Correo (Resend) | Invitación llega | Solo si está activado |
| Google Drive | Respaldo del cliente | Opcional; conecta el cliente |

## 8. Rendimiento y accesibilidad mínima

- **Rendimiento:** 20 ventas simultáneas sin error; login simultáneo hoy frena la API unos 3 s (hallazgo medio). Inicio < 2.5 s en 4G **[SUPUESTO: medir con Lighthouse en el celular]**.
- **Accesibilidad:** todo se usa con teclado (las tarjetas del Inicio ya tienen foco y Enter); contraste AA; botones con nombre; zonas táctiles ≥ 24 px (hoy falla en la barra de /venta/, hallazgo bajo); `prefers-reduced-motion` respetado.

## 9. Herramientas gratuitas

| Para | Herramienta | Uso |
|---|---|---|
| E2E navegador | Playwright | `pnpm test:e2e` (ya hay 155 pruebas) |
| Unitarias/integración | Vitest + Postgres | `pnpm check` |
| API | curl o Bruno/Insomnia | Repetir los pasos de la sección 7 |
| Accesibilidad | axe DevTools, Lighthouse | En Chrome, pestaña Lighthouse |
| Rendimiento | Lighthouse, k6 | k6 para carga de ventas |
| Manual | Esta planilla en una hoja de cálculo | Una fila por caso |

## 10. Anexos

**A. Datos ficticios:** empresa «Tienda Prueba Uno» (código `prueba-uno`), dueña `duena@example.test`, cajera `cajera@example.test`; productos «Proteína Demo 2 lb» (precio 2,500, costo 1,500), «Base Demo» (900 / 450), «Faja Demo M» (3,200 / 1,900); cliente «Cliente Demo» (cédula ficticia 000-0000000-0).

**B. Glosario:** ITBIS (impuesto), NCF/e-CF (comprobante fiscal), cuadre (efectivo contado contra esperado), equipo aprobado (celular o PC autorizado), operationId (identificador que evita cobrar dos veces).

**C. Orden de ejecución:** P0 aislamiento → P0 caja → P0 roles y sesión → P0 estados de cuenta → P1 inventario → P1 reportes → P1 seguridad → P2 pantallas, rendimiento y accesibilidad.

## Obligatorio antes de lanzar vs. mejora recomendada

| Obligatorio | Recomendado |
|---|---|
| Arreglar los 4 medios (recepción decimal, etiqueta ITBIS del estado de resultados, centavo en devoluciones, byte nulo 503) | Los 14 bajos |
| Contrato alineado con el sistema (gracia 7 o 10 días, día de pago, ventas sin conexión) | Seguro cibernético |
| Tope de IA confirmado en US$20 | Pruebas de usabilidad con 5 personas |
| Flujo 2.2 en celular y PC, sin fallas | Lighthouse ≥ 90 |
| Repositorio privado y cuenta bancaria en Render | k6 con 100 ventas/min |

## Versión de 1 página (para ejecutar hoy)

1. Crea 2 empresas de prueba (A y B) con datos del anexo A.
2. En A, haz el flujo 2.2 completo en el celular y anota cada total.
3. Cierra la caja: debe cuadrar al centavo (3,700 en efectivo con los datos del paso 2.2).
4. Toca cada cifra del Inicio: cada una abre su desglose y vuelve.
5. Con la sesión de A, intenta abrir una venta de B (sección 4): debe salir 404/403.
6. Entra como cajera e intenta cambiar un precio: debe salir «no autorizado».
7. Repite los pasos 2 y 4 en la PC.
8. Anota cualquier falla con la plantilla de la sección 6 y mándala a Claude nube.
