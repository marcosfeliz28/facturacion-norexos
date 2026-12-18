# Verificación del número de la tienda

Propuesta para decidir antes de activar las cuentas. APP-02 no verifica la propiedad del número. Nadie debe recibir acceso público mediante teléfono hasta resolver esta fase y revisar el tratamiento de los datos.

## Alternativas

| Vía | Coste | Riesgo y control |
| --- | --- | --- |
| Piloto manual desde el WhatsApp oficial | Tiempo de atención y supervisión. No requiere contratar un proveedor para diseñar la prueba. | Puede haber demoras, errores del operador o suplantación. Limitar participantes y horario, exigir autorización individual y conservar trazabilidad. |
| WhatsApp Business con mensajes de autenticación | Alta, integración, operación y tarifa del proveedor según país y volumen. Pedir cotización antes de decidir. | Depende de la disponibilidad del proveedor. Revisar contratos, datos compartidos, cuotas, caducidad y recuperación antes de escalar. |
| Mantener la cotización pública sin cuenta | Sin verificación adicional ni coste de proveedor nuevo. | No ofrece historial identificado. Es la opción segura mientras falten decisiones. |

## Piloto manual propuesto

Para un grupo reducido recomiendo la vía manual seleccionada, comenzando con pruebas ficticias. El máximo sugerido de tres personas, la franja, el responsable, su suplente y las invitaciones siguen pendientes de aprobación.

1. La tienda genera una solicitud pendiente y un código de un solo uso vinculado a esa solicitud y al número, con vencimiento y límite de intentos. No entrega sesión ni historial.
2. La persona inicia el contacto desde ese número al WhatsApp oficial. Un operador individual autorizado comprueba la coincidencia y valida la solicitud. La confirmación no entrega al operador una sesión del cliente.
3. El cliente retoma la solicitud original. Se registra únicamente fecha, estado y actor de la revisión. No se guarda en la bitácora el código, la conversación ni el número.
4. Para recuperar una cuenta se exige nueva prueba de control y otra prueba de continuidad, como una sesión previa válida o un medio de recuperación ya emitido. Se revocan las sesiones antiguas. Ante pérdida, reasignación o continuidad dudosa, congelar el vínculo y separar cualquier alta nueva del historial anterior. Liberar un número no acredita propiedad.

Habría que diseñar la pantalla de solicitud y reanudación, la revisión de gerencia con permisos y su procedimiento de recuperación. Antes del piloto, comprobar con casos sintéticos vencimiento, uso único, separación de solicitudes, acceso denegado antes de la validación y revocación. Detener la prueba ante cualquier inconsistencia. No se implementó este flujo, no se contactó a nadie y no se contrató ningún servicio.

## Condiciones previas obligatorias de DOT-002

**El modo teléfono debe permanecer apagado.** El piloto manual es la opción elegida para preparar la verificación. La prueba de control del número, su registro y la comprobación del estado verificado en el servidor siguen pendientes. Antes de permitir el acceso, exigir control comprobado de ese número tanto al crear la cuenta como al iniciar sesión, recuperar acceso o sustituir un vínculo. Un teléfono escrito previamente en una cuenta de correo no acredita titularidad. Sin prueba vigente no se permite reservar el número de forma definitiva, entregar sesión, mostrar historial ni enlazar datos anteriores.

### Transición desde correo

Antes de cambiar de modo, revisar en un entorno autorizado los casos con teléfono de RD y correo sin verificar, los teléfonos sin constancia de control y los conflictos de titularidad. Mantener la verificación de correo disponible en su modo original hasta resolverlos. Completar esa verificación y la del número por separado. Si no se acredita continuidad, dejar pendiente y aislado el vínculo. No saltar la verificación del correo, marcarlo verificado manualmente ni pasar historial a una cuenta nueva. Si quedan casos sin resolver, mantener el cambio bloqueado.

### Liberación por gerencia

Una persona de gerencia con autorización individual y terminal aprobada debe comprobar fuera del sistema la identidad, el control actual y la continuidad antes de solicitar una liberación. Los últimos cuatro dígitos y la fecha de alta sirven solo para localizar candidatos. Si hay dudas o coincidencias ambiguas, detenerse. Ante reasignación, tratar el caso por separado sin transferir el historial.

La operación exige una declaración de revisión, por ejemplo «Verificación externa de identidad» o «Revisión manual en sucursal». La bitácora conserva la categoría, el actor, la fecha y la referencia interna. Nunca poner teléfonos, correos, nombres, códigos ni conversaciones en el motivo. El servidor registra la declaración, carece de medios para comprobar por sí mismo que la revisión ocurrió. Los casos de práctica son exclusivamente para datos ficticios. La liberación revoca sesiones y enlaces. Sin correo, se desvincula el cliente, se inutiliza la clave y se sustituye el nombre. El historial aislado y el consentimiento no se reasignan. La liberación nunca concede una sesión.

### Comprobaciones antes de una migración autorizada

La migración histórica `202612160001` permanece intacta. Su eliminación del índice anterior y la creación de la restricción no admiten repetición parcial. Antes de una primera aplicación, en una copia autorizada y privada del esquema previo, verificar el estado en Prisma, la existencia del índice anterior y la ausencia del índice único y la restricción de destino. Si ya figura aplicada, no repetir. Si el estado difiere o la ejecución quedó incompleta, detener el proceso y elevarlo a la persona responsable de la base.

Para identificar las filas a las que esa migración quitaría la llave, guardar únicamente los identificadores resultantes en el registro de revisión de acceso restringido antes de migrar. No incluirlos en Git, mensajes ni informes públicos. Consulta de lectura sobre el estado anterior, sin números ni correos en la salida.

```sql
SELECT id
FROM (
  SELECT id, row_number() OVER (
    PARTITION BY "tenantId", "phoneKey" ORDER BY "createdAt", id
  ) AS lugar
  FROM "StoreAccount" WHERE "phoneKey" IS NOT NULL
) AS candidatas
WHERE lugar > 1
ORDER BY id;
```

Comprobar que hay un método de identidad válido por cuenta tras el cambio, resolver cualquier conflicto antes de autorizarlo y contrastar el resultado con el registro privado. La fila más antigua tampoco adquiere propiedad verificada. Una migración posterior no puede reconstruir con fiabilidad el conjunto anterior. No se añade una migración retroactiva ni se automatiza la reparación.

### Configuración y revisión final

- La sucursal efectiva del catálogo y la de cuentas deben coincidir. Ambas usan `main` por defecto. Para otra sucursal configurar las dos explícitamente y validar el ámbito de las cuentas anteriores antes de habilitar. El arranque comprueba la coincidencia antes de programar retención. No se activa la retención ni se aprueba un plazo.
- Gerencia puede contrastar una referencia guardada con `GET /store-accounts/quotes/:number` desde la API interna si están autorizadas ambas funciones. Solo se muestra el detalle comercial guardado de su ámbito. Un mensaje o un PDF por sí solo no acreditan el valor de una cotización.
- Siguen vigentes los topes por IP y número y el bloqueo de quince minutos tras cinco fallos. Los fallos concurrentes se contabilizan de forma atómica. El riesgo de bloqueo provocado por terceros requiere decisión de seguridad y un proceso de recuperación verificada antes de abrir el acceso.
- Se necesita revisión de Norexos 1, definir operador y suplente, horario y participantes y obtener autorización de apertura. Este documento no concede permisos ni activa funciones.
