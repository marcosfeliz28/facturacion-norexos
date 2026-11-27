# Plan: cuentas de cliente y puntos (pedido de Marcos, 27-nov-2026)

Estado: **plan, no construido**. Va después de publicar la tienda. Dueño técnico: Claude nube (N1). Diseño de pantallas: ChatGPT/Dot.

## Qué pidió Marcos
Comprar como anónimo o con usuario; con usuario, correo y datos completos, y permiso para publicidad, el cliente gana puntos acumulables; el canje se decide después.

## Piezas
1. **Servidor**: la tienda hoy es estática; las cuentas necesitan la API (la del catálogo público, separada de la caja). Tablas nuevas y aditivas: cliente web, consentimiento, movimientos de puntos. Nada de esto toca ventas, caja ni precios.
2. **Entrar sin contraseña**: enlace o código de un solo uso al correo (menos riesgo que guardar contraseñas). Límite de intentos y antispam.
3. **Consentimiento de publicidad**: casilla separada y sin marcar por defecto, con fecha, texto aceptado e IP guardados; darse de baja en un clic. Cumplir la Ley 172-13 de protección de datos de RD (revisar con el abogado de los términos).
4. **Puntos**: libro de movimientos (ganados, vencidos, canjeados), nunca un número suelto que se edita. Se ganan por: crear cuenta + datos completos + permiso de publicidad (cantidad la fija Marcos). Más adelante, por compras confirmadas en caja.
5. **Canje (lo decide Marcos)**: si un punto vale descuento, la caja lo aplica como descuento y **no puede bajar el margen del 15 %** (regla de dinero). Los precios del sistema no cambian por puntos.
6. **Unión con la caja**: más adelante, vincular la cuenta web con el cliente de la caja por correo o teléfono, con autorización del cliente.

## Decisiones que faltan (Marcos)
- Cuántos puntos por registrarse completo y por autorizar publicidad.
- Si se ganarán puntos por compras y cuántos por cada RD$.
- Cómo se canjean (descuento, regalo, envío) y si vencen.
- Qué datos pedir (nombre, teléfono, cumpleaños, área de interés).
- Quién manda la publicidad y por dónde (correo, WhatsApp).

## Orden propuesto
Publicar tienda → servidor de cuentas y consentimiento (sin puntos) → libro de puntos por registro → canje cuando Marcos decida → puntos por compras ligados a la caja.
