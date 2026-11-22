# 200 casos límite del negocio dominicano (DeepSeek, 22-nov-2026)

Formato: ID | Categoría | Situación | Pasos | Esperado | Prioridad. [D] = DECISIÓN DUEÑA según DeepSeek.

AP-01 | Apagones | Corte a mitad de venta | Añadir ítems, simular corte de red, recargar | La venta no queda a medias; al reintentar cobra 1 vez | P0
AP-02 | Apagones | Corte al pulsar Cobrar | Enviar petición, cortar red antes de respuesta | 1 sola venta (idempotencia) | P0
AP-03 | Apagones | Corte al cerrar caja | Iniciar cierre, cortar red antes de confirmar | Caja no cierra a medias o cierra con lo contado | P0
AP-04 | Apagones | Apagón 4h con cola | Modo offline, 5 ventas, reconectar | Las 5 llegan; ninguna duplicada | P0
AP-05 | Apagones | Internet lento (2G) | Latencia 2s, cobrar | Se completa sin error | P1
AP-06 | Apagones | Red cae a media venta | Desconectar tras agregar ítems | Pasa a offline o cancela con aviso claro | P1
AP-07 | Apagones | Caja se apaga en cierre | Apagar durante cierre | No se pierde el cierre anterior; estado consistente | P0
AP-08 | Apagones | Dos cajas, una offline | A offline vende stock 1; B online vende stock 1 | Al volver A, se resuelve conflicto de stock | P1
AP-09 | Apagones | Banco caído en transferencia | Fallo del banco | Venta queda pendiente, no pagada | P1
AP-10 | Apagones | Cajera nueva, apagón | Login cajera nueva, offline | Mensaje claro «modo offline activo» | P1
FI-01 | Fiado | Fiado sin cliente | Venta a crédito sin customerId | 400 «selecciona cliente» | P0
FI-02 | Fiado | Cliente sin cédula [D] | Crédito a cliente sin cédula | Permitir según config | P1
FI-03 | Fiado | Cédula duplicada | Crear cliente con cédula existente | Aviso de duplicado | P1
FI-04 | Fiado | Abono parcial efectivo | Fiado 1000, abono 300 | Saldo 700; caja +300 | P0
FI-05 | Fiado | Abono mixto | Fiado 1000, abono 300 efectivo + 200 tarjeta | Saldo 500; caja 300, banco 200 | P0
FI-06 | Fiado | Abono mayor al saldo [D] | Fiado 100, abono 150 | Rechazar o saldo a favor | P1
FI-07 | Fiado | Abono en dólares | Fiado RD, abono US | Convierte a tasa del día, guarda tasa | P1
FI-08 | Fiado | Moroso 90 días | Fiado impago 90 días | Alerta en Inicio del dueño | P1
FI-09 | Fiado | Incobrable | Marcar incobrable | Sale de cartera activa, bitácora | P2
FI-10 | Fiado | Fiado con NCF | Fiado con NCF, luego abono | Abono no genera NCF nuevo | P1
FI-11 | Fiado | Fiado a empleado | Crédito a empleado | Cuenta de empleado | P2
FI-12 | Fiado | Anular venta con abono | Fiado con abono, anular | Revierte saldo/abono correctamente | P0
FI-13 | Fiado | Abono con 2 tarjetas | Fiado 1000, 400 tarjeta + 600 tarjeta | Saldo 0, 2 transacciones | P0
FI-14 | Fiado | Pago con cheque | Abono con cheque | Número de cheque, por cobrar | P2
FI-15 | Fiado | Fiado sin firma | Fiado sin firma | Exige nombre y teléfono | P2
FI-16 | Fiado | Fiado con descuento | Fiado con 10 % | Saldo = total con descuento | P0
FI-17 | Fiado | Fiado con ITBIS | Fiado producto con ITBIS | ITBIS en la venta, no en el abono | P1
FI-18 | Fiado | A paga por B | Cliente A abona fiado de B | Doble autorización | P2
FI-19 | Fiado | Cliente con 2 fiados | Dos fiados | Saldos separados; abono elige | P1
FI-20 | Fiado | Cierre con fiados | Cerrar caja con fiados | Fiados no suman al efectivo esperado | P0
US-01 | Dólares | Pago básico US$ | Venta RD$1000, paga US$20 | Aplica tasa, cambio en RD$ | P1
US-02 | Dólares | Sin tasa | Pagar US$ sin tasa | Bloquear o pedir tasa | P0
US-03 | Dólares | Mixto moneda | 500 RD$ + 10 US$ | Total 1000, 2 monedas | P1
US-04 | Dólares | Cambio | Venta 1000, paga US$30 | Cambio en RD$ (o US$ según config) | P1
US-05 | Dólares | Tasa cambia | Venta 1 tasa A, venta 2 tasa B | Cada venta guarda su tasa | P1
US-06 | Dólares | Devolución en US$ | Pago US$, devolución | A la tasa original | P1
US-07 | Dólares | Billete grande | Venta US$5 con US$100 | Aviso de cambio grande | P2
US-08 | Dólares | Euros | Pagar en € | Rechazar o convertir si configurado | P2
US-09 | Dólares | Cierre con US$ | Cerrar caja con ventas US$ | Esperado separado por moneda | P0
US-10 | Dólares | Abono en US$ | Abono fiado RD$ en US$ | Convierte y actualiza saldo | P1
PR-01 | Propinas | Propina efectivo | Venta 1000 + 100 | Cobrado 1100, propina separada | P1
PR-02 | Propinas | Propina tarjeta | Venta 1000 + 100 tarjeta | Banco 1100, propina separada | P1
PR-03 | Propinas | ITBIS sobre propina | Venta con ITBIS + propina | ITBIS solo sobre productos | P0
PR-04 | Propinas | Recibo con propina | Imprimir | Distingue productos y propina | P1
PR-05 | Propinas | 2 meseros | Propina dividida | Asignable a ambos | P2
PR-06 | Propinas | Cierre con propinas | Cierre | Reporte de propinas por turno | P1
PR-07 | Propinas | Sin propina | Venta sin propina | No bloquea | P2
PR-08 | Propinas | Propina en fiado | Fiado con propina | Se cobra al saldar | P2
PR-09 | Propinas | Devolución con propina | Devolver | Propina también | P1
PR-10 | Propinas | Propina en US$ | Propina en dólares | Registrar moneda | P2
NF-01 | NCF | Por agotarse | Quedan 5 NCF | Aviso al dueño | P0
NF-02 | NCF | Agotado y pide factura | 0 NCF, pide comprobante | Bloquear venta con comprobante | P0
NF-03 | NCF | Agotado sin factura | 0 NCF, consumo sin comprobante | Permitir, «sin comprobante» | P0
NF-04 | NCF | Tipo incorrecto | Consumo con NCF de crédito | Alerta según cliente | P1
NF-05 | NCF | Duplicado | Forzar dos NCF iguales | Rechazar | P0
NF-06 | NCF | De otra caja | NCF de caja A en caja B | Segregación por caja | P1
NF-07 | NCF | Vencido | NCF con fecha vencida | Rechazar | P0
NF-08 | NCF | Anular venta con NCF | Anular | NCF anulado, no se reutiliza | P0
NF-09 | NCF | RNC mal formato | RNC inválido | Validar formato | P1
NF-10 | NCF | Cliente extranjero | Sin RNC | Consumo, no crédito fiscal | P1
CE-01 | Cajera | Producto equivocado | Venta hecha, error | Anular y rehacer con bitácora | P0
CE-02 | Cajera | Cobra de más | 1100 en vez de 1000 | Anular y rehacer; caja cuadra | P0
CE-03 | Cajera | Cobra de menos | 900 en vez de 1000 | Diferencia visible en cierre | P0
CE-04 | Cajera | Olvida propina | Propina no cobrada | Cierre la muestra pendiente | P1
CE-05 | Cajera | Descuento no autorizado | Cajera 10 % sin permiso | Alerta al dueño, margen visible | P1
CE-06 | Cajera | Vende sin stock [D] | Stock 0 | Bloquear o forzar | P0
CE-07 | Cajera | Precio viejo | Precio cambió | Usa el precio nuevo | P1
CE-08 | Cajera | Cambia precio | Edita precio manual | Solo si su rol lo permite, con bitácora | P0
CE-09 | Cajera | Venta abandonada | Venta a medias | Se cancela o queda en espera | P1
CE-10 | Cajera | Cliente equivocado | Fiado a A, era B | Anular y rehacer | P0
CE-11 | Cajera | Cierra sin contar | Cierre sin conteo | Bloquear | P0
CE-12 | Cajera | Olvida transferencia | Transferencia sin verificar | Cierre la muestra pendiente | P1
CE-13 | Cajera | Tarjeta falla, cobra efectivo | Cambio de método | Solo queda el efectivo | P0
CE-14 | Cajera | Omite RNC | Pide factura sin RNC | Alertar | P1
CE-15 | Cajera | No sabe cerrar | Cajera nueva | Pasos claros | P2
DS-01 | Devoluciones | Sin recibo | Devolver sin ticket | Buscar por fecha/cliente/producto | P1
DS-02 | Devoluciones | Sin recibo ni cliente [D] | — | Bloquear o pedir autorización | P0
DS-03 | Devoluciones | Perecedero | Devolver comida | Aviso de no revender | P1
DS-04 | Devoluciones | Después del cierre | Devolver al día siguiente | No toca el cierre anterior | P0
DS-05 | Devoluciones | Parcial | 1 de 3 ítems | Stock +1, total −1 ítem | P0
DS-06 | Devoluciones | Con NCF | Devolver venta con NCF | Nota de crédito | P0
DS-07 | Devoluciones | En US$ | Devolver pago US$ | Misma moneda y tasa | P1
DS-08 | Devoluciones | Con propina | — | Devuelve propina | P1
DS-09 | Devoluciones | Tarjeta [D] | Devolver pago con tarjeta | Reverso o efectivo | P1
DS-10 | Devoluciones | Tardía >90 días | — | Pide aprobación | P2
CT-01 | Turnos | Cambio con caja abierta | Entra cajera B | Cierre parcial y nueva apertura | P0
CT-02 | Turnos | Traspaso de efectivo | A entrega 5000 a B | Registro; ambas cuadran | P0
CT-03 | Turnos | Dos cajeras, 1 caja | — | Bloquear o rotar con bitácora | P1
CT-04 | Turnos | Cambio con venta abierta | — | Bloquear hasta terminar | P0
CT-05 | Turnos | Sale sin cerrar | — | Aviso al dueño | P0
CT-06 | Turnos | Nocturno | Cierre 2 a. m. | Fecha del inicio | P1
CT-07 | Turnos | Cambio con fiado | — | Fiado queda del cliente | P1
CT-08 | Turnos | Cambio de PC | — | Equipo nuevo requiere aprobación | P1
CT-09 | Turnos | Olvida PIN | — | Reset por gerente con bitácora | P1
CT-10 | Turnos | Despido con caja abierta | — | Dueña cierra a nombre de la cajera | P0
IL-01 | Red | 2G | — | Carga <5 s o offline | P1
IL-02 | Red | Sin internet 1h | — | Modo offline | P0
IL-03 | Red | Ping 3s | — | No duplica ventas | P0
IL-04 | Red | WiFi inestable | 50 % pérdida | Reintentos sin duplicar | P1
IL-05 | Red | Cambio WiFi/datos | — | No pierde la venta | P1
IL-06 | Red | API lenta 5s | — | Reintento | P1
IL-07 | Red | Exportar 10k | — | Progreso | P2
IL-08 | Red | Conflicto offline | 2 cajas offline mismo ítem | Resuelve conflicto | P0
IL-09 | Red | Reloj desfasado | — | Fecha del servidor | P1
IL-10 | Red | Modo avión | — | Offline automático | P1
DT-01 | Tarjetas | 2 tarjetas mismo banco | 500+500 | Ambas registradas | P0
DT-02 | Tarjetas | 2 tarjetas distinto banco | 500+500 | Ambas registradas | P0
DT-03 | Tarjetas | 1ra falla | — | Solo la exitosa | P0
DT-04 | Tarjetas | Devolución 2 tarjetas | — | A ambas o elegir | P1
DT-05 | Tarjetas | Tarjeta + efectivo | 500+500 | Mixto correcto | P0
DT-06 | Tarjetas | Tarjeta + transferencia | 500+500 | Mixto correcto | P0
DT-07 | Tarjetas | 3 tarjetas | — | Permitir con límite | P1
DT-08 | Tarjetas | Cierre con 2 tarjetas | — | Suma por banco separada | P0
DT-09 | Tarjetas | Terminal sin red | — | Aviso, reintento | P1
DT-10 | Tarjetas | Rechazada | — | Mensaje claro, no cobra | P0
BF-01 | Billetes | Falso | — | No hay detección automática | P2
BF-02 | Billetes | Reportar falso | — | Bitácora | P2
BF-03 | Billetes | Billete grande | 5000 por 100 | Aviso de cambio grande | P1
BF-04 | Billetes | Cambio sin venta | — | Bloquear o registrar | P2
BF-05 | Billetes | Faltante en cierre | Falta 2000 | Alerta al dueño | P1
SC-01 | Sencillo | Sin monedas | — | Aviso | P1
SC-02 | Sencillo | Cliente sin cambio | 5000 por 4900 | Redondeo o fiar | P1
SC-03 | Sencillo | Redondeo | Venta 4997 | Redondeo visible | P2
SC-04 | Sencillo | Monedas exactas | 4500 por 5000 | 500 de cambio | P1
SC-05 | Sencillo | Fondo 0 | Fondo 0, cambio grande | Aviso sin fondo | P0
SC-06 | Sencillo | Cambio en US$ | — | Solo con tasa | P1
SC-07 | Sencillo | Cambio con propina | 5000 por 4900+100 | Vuelto 0 | P1
SC-08 | Sencillo | Faltante sencillo | — | Alerta | P1
SC-09 | Sencillo | Paga en monedas | — | Aceptar | P2
SC-10 | Sencillo | Redondeo automático | 4997 | 5000 según config | P2
CM-01 | Combos | 3x2 | 3 productos, cobra 2 | Descuento correcto | P0
CM-02 | Combos | Vence | Promo vence medianoche | Se desactiva sola | P1
CM-03 | Combos | Combo + descuento [D] | — | Bloquear acumulación | P1
CM-04 | Combos | Sin stock | — | Bloquear | P0
CM-05 | Combos | Devolver ítem de combo | — | Deshace combo | P1
CM-06 | Combos | Error | — | Anular | P1
CM-07 | Combos | Fiado | — | Total con descuento | P1
CM-08 | Combos | Con NCF | — | ITBIS sobre total | P1
CM-09 | Combos | Cierre | — | Reporte separado | P1
CM-10 | Combos | US$ | — | Tasa aplicada | P2
CI-01 | Interés | 5 % | Fiado 1000 + 5 % | 1050 | P1
CI-02 | Interés | Sin interés | — | Cero | P1
CI-03 | Interés | Sobre saldo [D] | — | Saldo o total | P0
CI-04 | Interés | Pago anticipado [D] | — | Descuento o no | P1
CI-05 | Interés | Con NCF | — | ITBIS sobre interés (verificar) | P1
CI-06 | Interés | Cierre | — | Separado de ventas | P1
CI-07 | Interés | Mora | — | Interés adicional (legal) | P1
CI-08 | Interés | Simple/compuesto | — | Correcto | P1
CI-09 | Interés | Reporte | — | Total interés | P1
CI-10 | Interés | Devolución | — | Revertido o no | P1
RC-01 | RNC | Formato inválido | RNC 123 | Rechazar | P1
RC-02 | RNC | Empresa | Cliente con RNC | NCF crédito fiscal | P0
RC-03 | RNC | Extranjero | Sin RNC | Consumo | P1
RC-04 | RNC | RNC + cédula | — | Guarda ambos | P2
RC-05 | RNC | Duplicado | 2 clientes | Avisar | P1
RC-06 | RNC | Cambio | — | Bitácora | P1
RC-07 | RNC | Fiado | — | NCF al facturar | P1
RC-08 | RNC | Inactivo | — | Bloquear | P2
RC-09 | RNC | Dígito verificador | 9 dígitos | Validar | P1
RC-10 | RNC | Exportar | — | Incluye RNC | P1
DN-01 | Dev NCF | Devolver con NCF | — | Nota de crédito | P0
DN-02 | Dev NCF | Nota duplicada | Devolver 2 veces | Rechazar | P0
DN-03 | Dev NCF | Venta sin NCF | — | No genera nota | P1
DN-04 | Dev NCF | Cierre | — | Reporte | P1
DN-05 | Dev NCF | A DGII | — | Integración o manual | P1
DD-01 | Descuentos | 50 % margen bajo | — | Aviso a la dueña | P1
DD-02 | Descuentos | 100 % | Regalo | Autorización | P1
DD-03 | Descuentos | Cajera | Cajera intenta | Bloquear | P0
DD-04 | Descuentos | + combo [D] | — | Bloquear | P1
DD-05 | Descuentos | Fiado | — | Total con descuento | P1
DD-06 | Descuentos | Con NCF | — | ITBIS sobre total con descuento | P0
DD-07 | Descuentos | Cierre | — | Total descuentos | P1
DD-08 | Descuentos | US$ | — | Tasa | P2
DD-09 | Descuentos | Automático | — | Aplicar | P2
DD-10 | Descuentos | Vencido | — | No aplicar | P1
TM-01 | Mixtos | Crédito + efectivo | 2 ventas | Cierre suma ambas correctamente | P0
TM-02 | Mixtos | Devolución mixta | — | A ambos | P1
TM-03 | Mixtos | US$ + RD$ | 2 ventas | Cierre separa monedas | P0
TM-04 | Mixtos | Fiado + contado | Cierre | Fiado no suma al efectivo | P0
TM-05 | Mixtos | Propina + venta | Cierre | Propina separada | P1
CP-01 | Problemático | RNC inventado | — | Guardar | P2
CP-02 | Problemático | Regatea | Pide descuento | Cajera no puede, dueña sí | P0
CP-03 | Problemático | Sin recibo | Ver DS-01 | — | —
CP-04 | Problemático | Tarjeta ajena | — | Solo cobrar | P2
CP-05 | Problemático | Divide factura | 2 facturas de 1 venta | Bloquear | P1
CP-06 | Problemático | Factura a tercero | — | Cambiar cliente; venta queda | P1
CP-07 | Problemático | Rechaza NCF | — | Consumo | P1
CP-08 | Problemático | Devuelve 2 veces | — | Bitácora | P1
CP-09 | Problemático | Cédula ajena | — | Guardar | P2
CP-10 | Problemático | Extranjero | Sin RNC ni cédula | Nombre y pasaporte | P2
IP-01 | Inventario | Granel 0.5 | Vender 0.5 lb | Permitir | P1
IP-02 | Inventario | Por unidad 1.5 | Venta 1.5 de producto por unidad | Rechazar | P0
IP-03 | Inventario | Sin código | Búsqueda manual | Encontrar | P1
IP-04 | Inventario | Código dañado | — | Búsqueda manual | P2
IP-05 | Inventario | Stock negativo | Stock −1, vender | Bloquear o forzar | P0
IP-06 | Inventario | Costo 0 [D] | — | Permitir | P2
IP-07 | Inventario | Precio 0 | — | Bloquear | P1
IP-08 | Inventario | Devolver roto | — | No reingresa stock | P1
IP-09 | Inventario | Traspaso | Mover 10 | Ambas actualizadas | P1
IP-10 | Inventario | Con foto | — | Foto se mantiene | P2
