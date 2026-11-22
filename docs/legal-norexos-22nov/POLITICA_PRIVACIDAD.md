# Política de privacidad de Norexos (BORRADOR)

> **Borrador para auditoría, no es asesoría legal.** Reescrita el 22-nov-2026 sobre el borrador del 24-oct-2026. Debe revisarse con un abogado según la **Ley 172-13 que tiene por objeto la protección integral de los datos personales [VERIFICAR: nombre oficial completo]**. La política interna de la tienda de la dueña es otro documento (`docs/legal/POLITICA_PRIVACIDAD.md`) y no se toca aquí.
>
> **Marcas:** `[DATO]` = falta llenar; `[DECISIÓN DUEÑA: …]` = decisión comercial; `[VERIFICAR]` = cita legal por confirmar.

**Quién publica esta política:** [NOMBRE LEGAL] · RNC [RNC] · [DOMICILIO] · Contacto de privacidad: [CORREO DE PRIVACIDAD] · Sitio: [DOMINIO]
**Versión:** 1.0-borrador · **Vigencia desde:** [FECHA DE VIGENCIA]

## 1. Marco legal

1.1. Esta política se basa en la Ley 172-13 que tiene por objeto la protección integral de los datos personales [VERIFICAR: nombre oficial completo], y en los derechos a la intimidad (artículo 44) y de hábeas data (artículo 70) de la Constitución de la República Dominicana. [VERIFICAR: artículos constitucionales]

1.2. Nota para el abogado: buena parte de la Ley 172-13 regula sociedades de información crediticia. Hay que confirmar qué artículos aplican a un proveedor de software en la nube. Hoy no existe una autoridad general de protección de datos en la República Dominicana: la Ley 172-13 se hace valer por hábeas data, y la Superintendencia de Bancos solo tiene competencia sobre datos de crédito. [VERIFICAR]

## 2. Dos papeles distintos

| Datos | Quién decide para qué se usan (**responsable**) | Papel de Norexos |
|---|---|---|
| Datos de la cuenta: nombre y RNC del negocio, persona de contacto, correo, teléfono, pagos del plan, usuarios y registros de acceso al Servicio | **Norexos** | Responsable |
| Datos que el negocio carga sobre **sus** clientes, empleados y proveedores (nombre, teléfono, cédula o RNC, compras, fotos de facturas, etc.) | **El negocio cliente** | **Encargado**: los trata solo por cuenta del negocio y según sus instrucciones (ver `ACUERDO_TRATAMIENTO_DATOS.md`) |

2.1. Si usted es cliente de una tienda que usa Norexos y quiere saber qué datos suyos tiene, **diríjase a esa tienda**: ella es la responsable. Norexos la ayudará a responderle.

## 3. Qué datos tratamos como responsables

3.1. **Del negocio:** razón social, RNC, dirección, teléfono, correo, plan, estado de pago, referencias y comprobantes de transferencias.
3.2. **De las personas de contacto y usuarios:** nombre, correo o nombre de usuario, rol, sucursal, fecha y hora de entrada, dirección IP, equipo aprobado y acciones registradas en la bitácora. Las **contraseñas y PIN** se guardan con una función resumen irreversible: nadie, ni Norexos, puede leerlos.
3.3. **Uso del Servicio:** cantidad de preguntas de IA, errores técnicos y datos de rendimiento.
3.4. **Soporte:** los mensajes que el negocio nos envía.

No pedimos ni guardamos datos de tarjetas de pago.

## 4. Para qué los usamos y con qué base

4.1. **(a) Datos de la cuenta del Cliente:** nombre y RNC del negocio, persona de contacto, correo, teléfono, pagos del plan, usuarios y registros de acceso. Aquí **Norexos es responsable** y usa estas bases:

| Finalidad | Base legal propuesta |
|---|---|
| Crear la cuenta, prestar el Servicio y aplicar los límites del plan | Ejecución del contrato |
| Cobrar y verificar transferencias; emitir comprobantes fiscales | Ejecución del contrato y obligación legal |
| Seguridad: separar empresas, bitácoras, detectar accesos indebidos | Interés legítimo y obligación de seguridad |
| Soporte, incluido el acceso de solo lectura que el negocio activa | Ejecución del contrato y autorización del negocio |
| Avisos del Servicio (pagos, cambios, incidentes) | Ejecución del contrato |
| Estadísticas anónimas y agregadas para mejorar el Servicio | Interés legítimo [DECISIÓN DUEÑA] (HOY: no hay analítica ni publicidad en el producto) |
| Cumplir órdenes de autoridades competentes | Obligación legal |
| Mensajes comerciales sobre Norexos | **Consentimiento**, que se puede retirar en cualquier momento |

Base general de esta sección, salvo donde la tabla indica otra: ejecución del contrato y obligación legal [VERIFICAR: que la Ley 172-13 admita estas bases, y no solo el consentimiento, para los datos de la cuenta].

[VERIFICAR: la Ley 172-13 se apoya sobre todo en el **consentimiento** y sus excepciones; el abogado debe confirmar si «interés legítimo» y «ejecución del contrato» encajan en esas excepciones o si hay que pedir consentimiento expreso al registrarse.]

4.2. **(b) Datos de clientes, empleados y proveedores que el negocio carga** (nombre, teléfono, cédula o RNC, compras, fotos de facturas, etc.). Aquí **Norexos es encargado**:
- Trata estos datos solo por cuenta del negocio y según sus instrucciones, conforme al Acuerdo de Tratamiento de Datos.
- El negocio decide para qué usa esos datos y es quien **recaba el consentimiento** de sus titulares cuando la ley lo exige [VERIFICAR: que la Ley 172-13 exija ese consentimiento al negocio y en qué forma].
- Si un titular pregunta por sus datos en un negocio que usa Norexos, la solicitud va a ese negocio (ver sección 10).

**No vendemos datos personales** ni los usamos para publicidad de terceros.

## 5. Inteligencia artificial

5.1. Cuando un usuario usa el asistente, Norexos envía a Anthropic (EE. UU.), proveedor de IA, la pregunta y solo los datos de esa empresa que la respuesta necesita, o la imagen o PDF de la factura que se va a leer.
5.2. Se usa el servicio comercial de Anthropic, que según sus Términos Comerciales no entrena sus modelos con datos de la API de sus clientes, y que por defecto borra las entradas y salidas en 30 días [VERIFICAR: vigencia de este plazo en los términos vigentes de Anthropic].
5.3. Nunca se envían contraseñas, PIN, tokens de acceso ni datos de tarjetas.
5.4. La IA no toma decisiones automáticas con efectos jurídicos sobre personas: solo propone, y una persona revisa.

## 6. Con quién compartimos datos

| Proveedor | Para qué | Dónde |
|---|---|---|
| Render | Servidores y base de datos | Estados Unidos (región Virginia) |
| Anthropic | Funciones de IA (asistente y lectura de facturas) | Estados Unidos |
| [ALMACENAMIENTO DE RESPALDOS] [VERIFICAR: proveedor de respaldos] | Respaldos cifrados | [PAÍS] |
| Resend (si se activa) | Avisos y resúmenes por correo | Estados Unidos |
| Banco del Proveedor | Recibir transferencias | República Dominicana |
| Autoridades competentes | Solo cuando la ley u orden judicial lo exige | República Dominicana |

La lista vigente de proveedores está en el Acuerdo de Tratamiento de Datos.

Google Drive no está disponible en la versión en la nube de Norexos. En la versión instalada, es una opción de respaldo que conecta el propio negocio; no es un proveedor que Norexos contrate para tratar datos.

## 7. Transferencias internacionales

7.1. Los datos se guardan y procesan **fuera de la República Dominicana**, principalmente en **Estados Unidos**: en Render (región Virginia), Anthropic (IA) y Resend (correo).
7.2. Norexos elige proveedores con contratos que los obligan a confidencialidad y seguridad, y les entrega solo lo necesario.
7.3. Al aceptar esta política y el Contrato, el negocio **autoriza** esas transferencias y declara que, como responsable de los datos de sus clientes y empleados, cuenta con la base legal para permitirlas.
7.4. [VERIFICAR: requisitos de la Ley 172-13 para transferencias internacionales (nivel de protección adecuado o consentimiento expreso del titular) y si hace falta cláusula modelo o aviso específico a los titulares.]

## 8. Cuánto tiempo los guardamos

| Datos | Plazo propuesto |
|---|---|
| Cuenta activa | Mientras dure el contrato |
| Datos del negocio tras la baja | [DECISIÓN DUEÑA: 90 días] en solo lectura para exportar; luego se borran |
| Respaldos | Se borran al cumplirse su rotación de [DECISIÓN DUEÑA: 30 días] |
| Empresas de prueba no convertidas | [DECISIÓN DUEÑA: 30 días] después de terminar la prueba |
| Registros de facturación del plan | **10 años**, según el Código Tributario (Ley 11-92) [VERIFICAR: artículo exacto] |
| Bitácoras de seguridad | [DECISIÓN DUEÑA: 12 meses] (ver Acuerdo de Tratamiento de Datos 5.10) [VERIFICAR en el código: si hoy la IP de la bitácora se borra a los 90 días] |

## 9. Seguridad

9.1. Cada empresa está separada con dos cerrojos (en el programa y en la base de datos), con pruebas automáticas en cada cambio del sistema.
9.2. Conexión cifrada (HTTPS), respaldos cifrados, contraseñas con función resumen, permisos por rol, bitácora de acciones sensibles y aprobación de equipos.
9.3. El acceso de soporte es de **solo lectura**, lo activa el negocio, dura **24 horas** y queda registrado.
9.4. **Incidentes:** si un incidente afecta datos, Norexos avisa al negocio afectado sin demora indebida, en un plazo objetivo de [DECISIÓN DUEÑA: 72 horas] desde que lo confirma, con lo que se sabe y lo que se hizo. [VERIFICAR: si la ley dominicana exige avisar a una autoridad o a los titulares, y en qué plazo]

## 10. Sus derechos (acceso, rectificación, cancelación y oposición)

10.1. Toda persona puede pedir **acceso** a sus datos, su **rectificación** (corrección o actualización), su **cancelación** (supresión) y **oponerse** a ciertos tratamientos, y retirar un consentimiento dado. [VERIFICAR: artículos de la Ley 172-13 que regulan cada derecho y el plazo de respuesta]

10.2. **Cómo ejercerlos:**
- Si se trata de datos de la cuenta del negocio o de usuarios: escribir a [CORREO DE PRIVACIDAD] indicando nombre, empresa, el derecho que ejerce y una forma de confirmar su identidad.
- Si es cliente, empleado o proveedor de un negocio que usa Norexos: dirigirse a **ese negocio**. Si escribe a Norexos, le pasaremos la solicitud al negocio en [DECISIÓN DUEÑA: 2 días hábiles propuestos, igual que el Acuerdo de Tratamiento de Datos 8.1] y le avisaremos. Si el negocio no responde en 30 días, Norexos le informará cómo ejercer su derecho [DECISIÓN DUEÑA: confirmar este compromiso] [VERIFICAR: plazo y forma de ese aviso].

10.3. **Plazo de respuesta:** [VERIFICAR: plazo legal]; Norexos se compromete a responder en un máximo de [DECISIÓN DUEÑA: 10 días laborables]. El plazo corre desde que el responsable recibe la solicitud (en los casos de la sección 10.2, desde que la recibe el negocio cliente).

10.4. El ejercicio de estos derechos es gratuito.

10.5. Si la respuesta no le satisface, puede acudir a la acción de **hábeas data** ante los tribunales (Constitución, artículo 70) [VERIFICAR].

## 11. Menores de edad

Norexos es un servicio para negocios. **No está dirigido a menores de 18 años** y no recogemos a sabiendas datos de menores como usuarios. Si un negocio registra datos de clientes menores, lo hace bajo su responsabilidad y debe contar con la autorización de sus padres o tutores, conforme a la Ley 136-03 (Código para el Sistema de Protección y los Derechos Fundamentales de Niños, Niñas y Adolescentes). [VERIFICAR]

## 12. Cookies

Solo usamos almacenamiento técnico necesario (sesión y preferencias como el idioma). Ver `POLITICA_COOKIES.md`.

## 13. Cambios

Avisaremos los cambios de esta política por correo y dentro del Servicio con al menos 30 días [DECISIÓN DUEÑA], salvo cambios exigidos por ley con plazo menor. Si un cambio requiere nuevo consentimiento, lo pediremos.

## 14. Contacto

[NOMBRE LEGAL] · [DOMICILIO] · [CORREO DE PRIVACIDAD]
