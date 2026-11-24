# Acuerdo de tratamiento de datos personales (encargo del tratamiento) — Norexos (BORRADOR)

> **Borrador para auditoría, no es asesoría legal.** Forma parte del `CONTRATO_SUSCRIPCION_SAAS.md`. Redactado el 22-nov-2026 según la Ley 172-13 sobre protección de datos de carácter personal. La ley dominicana no trae un modelo detallado de contrato de encargo como el europeo; este acuerdo sigue buenas prácticas internacionales y debe ajustarlo un abogado. [VERIFICAR: artículos de la Ley 172-13 sobre tratamiento por cuenta de terceros, deber de seguridad y deber de secreto]
>
> **Marcas:** `[DATO]` = falta llenar; `[DECISIÓN DUEÑA: …]` = decisión comercial; `[VERIFICAR]` = cita legal por confirmar.

**Versión:** 1.0-borrador · **Vigencia desde:** [FECHA DE VIGENCIA]

## 1. Partes y papeles

1.1. **Responsable del tratamiento:** el Cliente identificado en el Contrato. Decide para qué y cómo se usan los datos personales de **sus** clientes, empleados, proveedores y demás personas que registra en Norexos.

1.2. **Encargado del tratamiento:** [NOMBRE LEGAL], RNC [RNC], domicilio [DOMICILIO] («Norexos»). Trata esos datos **solo por cuenta del Cliente** para prestarle el Servicio.

1.3. Para los datos de la cuenta del Cliente (contacto, facturación, usuarios, uso), Norexos es responsable y se rige por la Política de Privacidad, no por este acuerdo.

## 2. Objeto, duración y naturaleza

| Elemento | Descripción |
|---|---|
| **Objeto** | Alojar, guardar, respaldar, consultar, mostrar, procesar con IA a pedido de un usuario y exportar los datos que el Cliente carga en Norexos. |
| **Duración** | La del Contrato, más el plazo de exportación y borrado de la cláusula 10. |
| **Naturaleza** | Servicio de software en la nube (SaaS) con separación por empresa. |
| **Categorías de titulares** | Clientes del Cliente; empleados y usuarios del Cliente; proveedores y sus contactos. |
| **Categorías de datos** | Identificación y contacto (nombre, teléfono, correo, dirección, cédula o RNC); datos comerciales (compras, ventas, saldos, créditos, devoluciones); datos laborales básicos de usuarios (rol, sucursal, turnos de caja, acciones en bitácora); imágenes o PDF de facturas y comprobantes. |
| **Datos sensibles** | El Servicio **no está diseñado** para datos sensibles (salud, religión, origen, datos biométricos, etc.). El Cliente se compromete a no cargarlos. [VERIFICAR: definición de datos sensibles en la Ley 172-13] |

## 3. Obligaciones del Cliente (responsable)

3.1. Tener una **base legal** (por ejemplo, el consentimiento de sus clientes cuando la ley lo exija) para cargar los datos y para permitir su tratamiento por Norexos y sus subencargados, incluidas las transferencias internacionales de la cláusula 7.
3.2. Informar a sus clientes y empleados sobre el tratamiento, con su propio aviso de privacidad.
3.3. Cargar solo los datos necesarios y mantenerlos exactos.
3.4. Atender los derechos de los titulares (cláusula 8).
3.5. Dar instrucciones lícitas. Las instrucciones del Cliente son este acuerdo, el Contrato y las acciones que sus usuarios hacen en el Servicio.

## 4. Obligaciones de Norexos (encargado)

4.1. Tratar los datos **solo según las instrucciones documentadas** del Cliente y para prestar el Servicio. Si una instrucción le parece ilegal, avisará al Cliente y podrá no ejecutarla.
4.2. **No usar los datos para fines propios**, no venderlos, no usarlos para publicidad ni para entrenar modelos de IA.
4.3. No comunicarlos a terceros salvo a los subencargados autorizados (cláusula 6) o por obligación legal (cláusula 4.7).
4.4. Garantizar que su personal y colaboradores con acceso estén obligados a **confidencialidad** y accedan solo cuando haga falta.
4.5. Aplicar las **medidas de seguridad** de la cláusula 5.
4.6. Ayudar al Cliente a atender los derechos de los titulares y a cumplir sus obligaciones de seguridad y aviso de incidentes.
4.7. Si una autoridad le exige los datos, avisar al Cliente antes de entregarlos, salvo que la ley lo prohíba, y entregar solo lo exigido.
4.8. Llevar registro de los accesos de soporte y de las acciones sensibles.

## 5. Medidas de seguridad

5.1. **Separación por empresa** en el programa y en la base de datos (seguridad a nivel de fila), con pruebas automáticas en cada cambio.
5.2. **Cifrado** en tránsito (HTTPS/TLS) y **respaldos cifrados**.
5.3. **Contraseñas y PIN** guardados con función resumen irreversible.
5.4. **Permisos por rol** y aprobación de equipos por el Cliente.
5.5. **Bitácora** de acciones sensibles (ventas, anulaciones, ajustes, accesos de soporte).
5.6. **Acceso de soporte** solo con autorización del Cliente, de **solo lectura**, por **24 horas** y registrado.
5.7. Gestión de vulnerabilidades y actualizaciones de seguridad.
5.8. Si se activa monitoreo de errores, los mensajes se limpian de correos, cédulas, teléfonos, tokens e identificadores antes de enviarse.
5.9. Norexos puede mejorar estas medidas; no las reducirá por debajo del nivel aquí descrito.

## 6. Subencargados

6.1. El Cliente **autoriza** a Norexos a usar los siguientes subencargados:

[LISTA: completar y mantener al día]

| Subencargado | Servicio | Ubicación | Datos que recibe |
|---|---|---|---|
| Render | Servidores, base de datos y almacenamiento | Estados Unidos (región Virginia) | Todos los datos del Servicio |
| [PROVEEDOR DE IA] | Asistente de IA y lectura de facturas | [PAÍS] | La pregunta y los datos necesarios para responderla; imágenes o PDF de facturas que el usuario envía |
| [PROVEEDOR DE CORREO] | Envío de avisos y resúmenes | [PAÍS] | Correo del destinatario y contenido del aviso |
| [ALMACENAMIENTO DE RESPALDOS, si es distinto de Render] | Respaldos cifrados | [PAÍS] | Respaldos cifrados |
| [MONITOREO DE ERRORES, p. ej. Sentry, solo si se activa] [DECISIÓN DUEÑA] | Diagnóstico de fallas | [PAÍS] | Mensajes técnicos sin datos personales |

6.2. **Respaldo en Google Drive del propio Cliente:** si el Cliente conecta su propia cuenta de Google Drive para recibir respaldos, Google actúa por cuenta del Cliente, no de Norexos. [VERIFICAR: si esta función está activa en la versión nube]

6.3. Norexos impone a cada subencargado, por contrato, obligaciones de confidencialidad y seguridad al menos equivalentes a las de este acuerdo, y **sigue siendo responsable** frente al Cliente por ellos.

6.4. **Cambios:** Norexos avisará con al menos **30 días** antes de agregar o cambiar un subencargado. El Cliente puede oponerse por motivos razonables de protección de datos; si no se llega a una solución, puede terminar el Contrato sin penalidad y con reembolso de la parte pagada no usada.

## 7. Transferencias internacionales

7.1. Los datos se alojan y procesan fuera de la República Dominicana (cláusula 6). El Cliente autoriza esas transferencias.
7.2. Norexos solo usa subencargados con compromisos contractuales de seguridad y confidencialidad.
7.3. [VERIFICAR: requisitos de la Ley 172-13 para transferencias internacionales; si exige país con nivel adecuado, consentimiento expreso del titular o cláusulas contractuales específicas, añadirlas aquí.]

## 8. Derechos de los titulares

8.1. Si un titular escribe a Norexos para ejercer acceso, rectificación, cancelación u oposición sobre datos del Cliente, Norexos **pasará la solicitud al Cliente** en un máximo de [5 días laborables] y no responderá por su cuenta salvo instrucción del Cliente.
8.2. El Servicio permite al Cliente consultar, corregir, exportar y borrar los datos de sus clientes. Si hace falta una ayuda técnica adicional, Norexos la prestará en un plazo razonable.

## 9. Incidentes de seguridad

9.1. Norexos avisará al Cliente **sin demora indebida** y, como objetivo, dentro de las **[DECISIÓN DUEÑA: 72 horas]** siguientes a confirmar un incidente que afecte sus datos.
9.2. El aviso dirá, en lo posible: qué pasó, qué datos y cuántas personas podrían estar afectados, consecuencias probables, medidas tomadas y propuestas, y un contacto.
9.3. Norexos ayudará al Cliente si este debe avisar a autoridades o titulares. [VERIFICAR: obligación legal de notificación en la República Dominicana]
9.4. El aviso de un incidente no es reconocimiento de culpa.

## 10. Fin del encargo: devolución y borrado

10.1. Durante el Contrato y hasta [DECISIÓN DUEÑA: 90 días] después de terminar, el Cliente puede **exportar** todos sus datos.
10.2. Pasado ese plazo, Norexos **borra** los datos de los sistemas activos y, de los respaldos, al cumplirse su rotación de [DECISIÓN DUEÑA: 30 días].
10.3. Norexos solo conserva lo que una ley le obligue a guardar, bloqueado y sin usarlo para otra cosa. [VERIFICAR]
10.4. A pedido, Norexos certifica el borrado por escrito.

## 11. Auditoría

11.1. Norexos pondrá a disposición del Cliente la información razonable para demostrar que cumple este acuerdo (descripción de medidas, lista de subencargados, resumen de pruebas de separación).
11.2. Una auditoría presencial o técnica se puede pactar una vez al año, con aviso de 30 días, a cargo del Cliente, sin acceso a datos de otros clientes ni a secretos de seguridad que pongan en riesgo el Servicio. [DECISIÓN DUEÑA]

## 12. Responsabilidad

12.1. Cada parte responde por sus propios incumplimientos de este acuerdo y de la Ley 172-13.
12.2. Si Norexos usa los datos para fines distintos de los instruidos, se le considerará responsable de ese tratamiento. [VERIFICAR]
12.3. Los límites de responsabilidad del Contrato (cláusula 16) aplican según lo que allí se dice sobre protección de datos.

## 13. Prioridad

Si este acuerdo contradice el Contrato o los Términos en materia de datos personales, **manda este acuerdo**.

---

**Aceptación:** este acuerdo se acepta junto con el Contrato, en línea o en papel, conforme a la Ley 126-02 sobre Comercio Electrónico, Documentos y Firmas Digitales.

| Por Norexos | Por el Cliente |
|---|---|
| [NOMBRE LEGAL] · RNC [RNC] | [NOMBRE O RAZÓN SOCIAL DEL CLIENTE] · RNC/Cédula [RNC/CÉDULA DEL CLIENTE] |
| [REPRESENTANTE] | [REPRESENTANTE DEL CLIENTE] |
| Firma: ______________________ | Firma: ______________________ |
