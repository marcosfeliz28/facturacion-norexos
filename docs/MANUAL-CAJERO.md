# Manual de la cajera — Nexora POS

Una tarea por página. **Datos ficticios** en las capturas de la aplicación local; no muestran cuentas ni ventas reales. Los importes de ejemplo no son límites del negocio. Sin NCF, el ticket dice **DOCUMENTO NO FISCAL – NO ES COMPROBANTE FISCAL**.

**Estado de las imágenes:** renovadas el 10 de octubre de 2026 con la interfaz wave3 integrada, en una aplicación local y con respuestas API ficticias. Orientan sobre formularios y botones; no prueban permisos del servidor, operaciones ejecutadas ni producción. Base, variantes de celular y límites: [CAPTURAS_MANUAL.md](CAPTURAS_MANUAL.md).

## 1. Entrar y abrir caja

1. Escribe tu usuario y contraseña. Si pide cambiarla, completa las cinco reglas y confirma tu nueva clave; no la compartas. Para cambiarla otro día, abre el menú de tu nombre (arriba a la derecha) → **Cambiar mi contraseña**. Si la olvidaste, pide a la administración **Restablecer contraseña**. Si solo quedó bloqueada por intentos fallidos y la recuerdas, espera 15 minutos o pide lo mismo a la administración.
2. En **Caja**, pulsa **Abrir mi caja** y cuenta el efectivo físico que recibes como fondo inicial.
3. Escribe el monto y pulsa **Guardar**. Si es menor que el sugerido, explica la diferencia en la nota. El fondo menor no requiere PIN.
4. Si ya existe caja abierta, no la abras otra vez: revisa Caja y llama a gerencia. Cada persona usa su usuario y equipo aprobado.

![Abrir caja y registrar el fondo](capturas/manual/01-abrir-caja.png)

**Comprueba:** Caja abierta y tu nombre. Si el equipo requiere aprobación, gerencia lo aprueba en Configuración > Equipos. No abras caja solo para consultar.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 2. Preparar una venta

1. En **Punto de venta**, busca nombre/código o escanea; confirma talla, color o tono.
2. Toca el artículo para agregarlo. Revisa cantidad con **− / +**, precio y existencia.
3. Selecciona al cliente (F4). Si no existe, usa **Nuevo cliente aquí mismo**, escribe el nombre y **Guardar y usar cliente**. Los demás datos son opcionales.
4. Revisa el total. No uses otro cliente o producto para saltar un error de stock.

![Catálogo y carrito](capturas/manual/02-vender.png)

**Si falta el artículo:** prueba menos palabras o su código. Si no aparece, avisa a gerencia; no sustituyas por otro producto.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 3. Cobrar, descuento y PIN

1. Pulsa **Cobrar** (F12). Elige **Efectivo**, **Tarjeta** o **Transferencia**, indica monto y **Agregar pago**.
2. En efectivo escribe lo recibido y entrega el cambio indicado. En tarjeta completa los campos visibles: últimos cuatro dígitos, aprobación, marca, terminal si aparece y tipo. En transferencia escribe la cuenta y la referencia.
3. Para pago mixto, agrega cada método hasta que Pendiente sea RD$ 0.00. Pulsa **Finalizar venta** una sola vez y espera confirmación.
4. En **Crédito / contraentrega**, identifica al cliente y confirma el acuerdo con gerencia. El saldo pendiente no es efectivo cobrado. Si pide **PIN del gerente para aprobar la venta**, el gerente lo escribe personalmente.
5. Un descuento sobre tu autorización requiere motivo y PIN de gerente. No dividas facturas para evitar controles. Administración (Marcos o Génesis) registra y verifica luego los abonos del crédito.
6. Si rechaza límite o autorización, consulta a gerencia. Esta pantalla no pide vencimiento del crédito.

![Crédito y contraentrega](capturas/manual/03-credito.png)

**Importante:** crédito y autorizaciones requieren internet. Nunca guardes ni compartas el PIN. Si se pierde la respuesta, sigue la página 8.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 4. Retirar efectivo

1. En **Caja**, con tu caja abierta, pulsa **Movimiento**.
2. En Tipo elige **Salida de efectivo**. Escribe monto positivo y motivo claro.
3. Pide al gerente que escriba su PIN si las salidas acumuladas del turno superan el límite configurado.
4. Pulsa **Guardar** una sola vez. Entrega solo lo autorizado y conserva el comprobante según el procedimiento de la tienda.

![Movimiento de efectivo y autorización](capturas/manual/04-retiro.png)

**No confundas:** retirar dinero no anula una venta. Si falta efectivo o falla el PIN, no alteres el monto para saltar controles; avisa a gerencia.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 5. Recibir una devolución

1. Pide el comprobante y localiza la operación en **Ventas**. No crees una venta negativa.
2. Llama a gerencia para comprobar plazo y condiciones configurados por la tienda.
3. La persona con permiso de gerencia abre su propia caja para procesar la devolución, pulsa **Devolver** y selecciona artículo, cantidad, estado, motivo y método de reembolso.
4. No devuelvas más unidades que las vendidas. Suplementos/maquillaje abiertos y artículos dañados no vuelven al stock vendible.
5. Conserva la nota de crédito interna. Entrega un reembolso solo cuando gerencia y sistema lo confirmen; la deuda pendiente se reduce primero.

![Formulario de devolución abierto por gerencia](capturas/manual/05-devolucion-gerente.png)

**Acceso:** la captura muestra un formulario de gerencia, sin ejecutar la devolución. Tu cuenta de cajera sirve para localizar la venta; si no aparece **Devolver**, llama a gerencia.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 6. Anular: solo administración (Marcos o Génesis)

1. En **Ventas**, busca una venta hecha por ti y pulsa **Solicitar anulación**.
2. Elige el **Tipo de motivo**, completa **Explica el motivo** y pulsa **Guardar**.
3. Consulta el estado en **Solicitudes de anulación**. Puedes cancelar una solicitud pendiente.
4. Administración revisa la solicitud y decide si aprueba o rechaza. No repitas la venta mientras espera.
5. Solo administración puede pulsar **Anular** directamente. El rol gerente no ve ese botón.
6. Si hubo devoluciones o abonos, administración determina el procedimiento. No fuerces la anulación.
7. Si la caja original cerró y hubo efectivo, administración necesita caja abierta y efectivo suficiente para reembolsar.
8. **Devolver** también requiere una caja abierta de la persona autorizada.

![Confirmación de anulación en una cuenta de administración](capturas/manual/06-anulacion-admin.png)

**Tu usuario de cajera solicita la anulación, pero no la aprueba.** No pidas ni uses la contraseña de administración.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 7. Cerrar caja ciega e imprimir

1. Conecta internet y sincroniza pendientes antes de cerrar. En **Caja**, pulsa **Cerrar y arquear**.
2. Cuenta físicamente monedas y billetes; escribe cantidades por denominación. No copies un monto esperado: la cajera no debe verlo.
3. Cierra primero el verifón y escribe en **Tarjeta declarada** el total que imprimió; escribe 0 solo si no hubo cobros con tarjeta o si el verifón anuló el cobro (el sistema pide entonces la justificación y el PIN de un gerente; la dueña, solo la justificación). Si hubo cobros con tarjeta, el **número de lote** es obligatorio; si el verifón anuló el cobro y no hay lote, escribe **SIN LOTE**: el sistema pide la justificación de lo que pasó y el PIN de un gerente (la dueña, solo la justificación). Después de cerrar, imprime también **Productos vendidos de esta caja** y **Facturas por forma de pago**. Las transferencias no se cuentan: las suma el sistema. **Los campos vacíos representan RD$ 0.00**: nunca se rellenan con lo esperado.
4. Registra vales, efectivo **Entregado** a la dueña y revisa **Dejado en caja**. Explica incidencias en Notas; si pide nota adicional, describe lo ocurrido sin inventar cifras.
5. Marca **Confirmo que conté efectivo y tarjeta**. Revisa todo y pulsa **Cerrar caja e imprimir cuadre** una sola vez.
6. Entrega efectivo y comprobantes. Conserva el cuadre que se imprime después del cierre y pide a gerencia revisar las diferencias. No cambies conteos para hacerlos coincidir.

![Conteo ciego y confirmación](capturas/manual/07-cierre-ciego.png)

**Si no cierra:** sincroniza pendientes y pide ayuda. No abras otra caja para esconder el problema.

<div class="manual-page-break" style="break-after: page; page-break-after: always;"></div>

## 8. Sin internet o respuesta perdida

1. Si antes del cobro el indicador de la barra superior dice **Sin conexión** (en vez de **En línea**; en el celular solo se ve el ícono de wifi tachado), espera a que vuelva a decir **En línea**. Si tu tienda lo permite, puedes vender en efectivo sin internet: la venta queda guardada en el equipo y el indicador dice **Sin conexión · 1** (el número son las ventas por enviar). Las ventas offline están desactivadas por defecto; solo administración puede habilitarlas en **Configuración → Negocio y reglas → Editar configuración → «Permitir ventas sin conexión»** y asumir revisión posterior.
2. Lee el mensaje que aparece después de perder la respuesta.
   - Si dice **pendiente de confirmación**, no cobres otra vez. El sistema comprobará la venta cuando vuelva la conexión.
   - Si dice que no sabe si quedó registrada, conserva el carrito. Al volver la conexión, pulsa **Finalizar venta** otra vez con los mismos pagos.
3. Al volver internet las ventas se envían solas. Revisa **Caja > Ventas guardadas en este dispositivo** (también se ve sin internet): **Pendiente** espera conexión; pulsa **Sincronizar** si quieres enviarlas ya.
4. Si dice **Requiere revisión**, la fila explica qué pasó y qué hacer. Conserva el dispositivo y sus datos: no borres el navegador ni reinstales la app.
   - **Falta inventario:** gerencia ajusta el inventario y tú pulsas **Reintentar**.
   - **Cambió un precio:** pulsa **Actualizar precios y reintentar**.
   - **No se puede reintentar** (pasaron 48 horas, se desactivaron las ventas sin conexión o no hay unidades): pulsa **Descartar con PIN de gerente**; gerencia escribe el motivo y su PIN en tu equipo. También puede entrar con su usuario en ese equipo y pulsar **Descartar**. Queda en la bitácora con lo que cobraste, y una alerta avisa a gerencia: si el dinero quedó en la gaveta, el cuadre lo mostrará como sobrante.
5. No tramites crédito ni autorizaciones con PIN sin conexión. No cierres caja con operaciones locales por resolver: la ventana de cierre avisa cuántas quedan y qué hacer.
6. Con artículos en el carrito o ventas por enviar, la sesión no se cierra por inactividad mientras alguien toque la pantalla y, si nadie la toca, hasta 2 horas; sin internet y con ventas por enviar no se cierra nunca. Pasado el tope la pantalla pide la contraseña, pero el carrito se conserva y vuelve al entrar (un carrito de más de 12 horas se descarta). Si recargas la página, el carrito vuelve a aparecer; una venta ya cobrada no vuelve.

![Caja sin conexión](capturas/manual/08-sin-internet.png)

**Regla de oro:** si no sabes si se registró una venta, consúltala; nunca la cobres otra vez por intuición.

La revisión de código de las reglas de dinero y permisos está en [VERIFICACION_MANUAL.md](VERIFICACION_MANUAL.md), con su base y alcance. Las nuevas capturas son una revisión visual local con fixtures: no sustituyen pruebas de autorización del servidor ni certifican el despliegue. Los nombres de botones y atajos son orientación de interfaz.
