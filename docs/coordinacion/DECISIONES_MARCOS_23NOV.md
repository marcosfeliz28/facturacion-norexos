# Decisiones de Marcos (23-nov-2026, madrugada) — respuestas al «paso 1»

Fuente: mensaje de Marcos a Claude nube. Lo que está en **[CONFIRMAR]** es interpretación de Claude nube.

| # | Tema | Decisión |
|---|---|---|
| 1 | ITBIS en los precios | Los precios **llevan el ITBIS incluido**; se **marca (desglosa) en la factura** y **no se descuenta/resta** del margen ni de lo que recibe el negocio. **[CONFIRMAR]** |
| 11 | e-CF | **No se vende nada junto a un emisor de e-CF por ahora.** El e-CF no va incluido. Norexos asigna NCF B01/B02; la factura electrónica e-CF no está incluida |
| 2 | Tope de responsabilidad | Marcos dijo «no quiero tope ni seguro cibernético» pero **no entendió qué es el tope**. **Sin cambio en el contrato hasta que lo confirme** (ver mensaje de Claude nube) |
| 8 | Gracia | **7 días** (igual que el sistema) |
| 9 | Pago | Se paga por **aniversario de la suscripción**, con período **mensual, trimestral, de 6 meses o anual** (el sistema ya acepta 1 a 12 meses) |
| 3 | Estado de resultados | Cambiar **solo la etiqueta** a «con ITBIS». No tocar la fórmula |
| 4 | Precio 0 | **Se permite** (regalos). Hallazgo 13 cerrado: por diseño |
| 5 | Código de barras | Ya existe: campo por producto, carga por Excel y búsqueda al escanear en caja. Mantener y blindar (hallazgo 9: byte nulo) |
| 6 | Paquetes de IA | **Se deja para después** de la fase de venta normal; se decide sentados juntos |
| 7 | Soporte | **Lunes a sábado, de 8 a. m. a 6 p. m., por WhatsApp**. Tiempo de respuesta: sin definir |
| 12 | Cierre con tarjeta | **Exigir número de lote y total del cierre de la terminal** |
| 13 | Devolución en efectivo por gerencia | **Alerta** (umbral propuesto RD$2,000; Marcos dijo sí) |
| 24 | Faltantes | **Alerta** por faltantes acumulados: RD$500 en 7 días (Marcos dijo sí) |
| 27 | Gastos | **Aprobación de la dueña** (umbral propuesto RD$5,000; Marcos dijo sí) |
| 10 | Empresa de demostración | La arma Claude nube; falta el correo de Marcos |
| — | Descuento FS-0000769 (26 %) | **Marcos lo autoriza** (entendido así: «el descuento de la 769») **[CONFIRMAR]** |

## Reparto del trabajo de código
- **Claude nube:** hallazgos 19 (lote y total en el cierre con tarjeta), 22, 24, 27 (alertas y aprobación) y la etiqueta del #5. En el producto primero; la tienda después, con su OK.
- **ChatGPT:** todo lo demás de `ORDEN_CHATGPT_QA_ARREGLOS_22NOV.md` (#4, #6, #1, #9, #2, #3, #7, #8, #10, #11, #12, #14, #15, #16, #17, #21, #28, NCF) y los textos de /venta/ (ver abajo). **No toca** 19, 22, 24, 27, 5 ni 13.
- Pendientes de OK de Marcos (Claude nube): 20 (entrega con PIN del receptor), 23 (aviso al usar el PIN de la dueña), 25 (recepción a ciegas), 26 (factura del proveedor en el pago).

## Textos de /venta/ para ChatGPT (con estas decisiones)
1. Debajo de los precios: «Precios en RD$ con ITBIS incluido».
2. Línea visible: «Comprobantes NCF (B01 y B02). La factura electrónica e-CF no está incluida.» No prometer integración con emisores de e-CF.
3. Soporte: «Soporte por WhatsApp de lunes a sábado, de 8 a. m. a 6 p. m.» (reemplaza «Confirmamos canal y horario»).
4. Ventas sin internet: «Opcional: tú la activas.» No decir que viene encendida.
5. No mencionar Google Drive en la nube ni respaldos en Drive.
6. Paquetes de IA: dejar como están hasta que Marcos decida.
