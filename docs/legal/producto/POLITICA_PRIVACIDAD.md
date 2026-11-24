# Política de privacidad de Norexos (BORRADOR)

> **Borrador para auditoría, no es asesoría legal.** Reescrita el 22-nov-2026 sobre el borrador del 24-oct-2026. Debe revisarse con un abogado según la **Ley 172-13 sobre protección de datos de carácter personal**. La política interna de la tienda de la dueña es otro documento (`docs/legal/POLITICA_PRIVACIDAD.md`) y no se toca aquí.
>
> **Marcas:** `[DATO]` = falta llenar; `[DECISIÓN DUEÑA: …]` = decisión comercial; `[VERIFICAR]` = cita legal por confirmar.

**Quién publica esta política:** [NOMBRE LEGAL] · RNC [RNC] · [DOMICILIO] · Contacto de privacidad: [CORREO DE PRIVACIDAD] · Sitio: [DOMINIO]
**Versión:** 1.0-borrador · **Vigencia desde:** [FECHA DE VIGENCIA]

## 1. Marco legal

1.1. Esta política se basa en la Ley 172-13 que tiene por objeto la protección integral de los datos personales [VERIFICAR: nombre oficial completo], y en los derechos a la intimidad (artículo 44) y de hábeas data (artículo 70) de la Constitución de la República Dominicana. [VERIFICAR: artículos constitucionales]

1.2. Nota para el abogado: buena parte de la Ley 172-13 regula sociedades de información crediticia. Hay que confirmar qué artículos aplican a un proveedor de software en la nube y si existe una autoridad de control con competencia general. [VERIFICAR]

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

| Finalidad | Base legal propuesta |
|---|---|
| Crear la cuenta, prestar el Servicio y aplicar los límites del plan | Ejecución del contrato |
| Cobrar y verificar transferencias; emitir comprobantes fiscales | Ejecución del contrato y obligación legal |
| Seguridad: separar empresas, bitácoras, detectar accesos indebidos | Interés legítimo y obligación de seguridad |
| Soporte, incluido el acceso de solo lectura que el negocio activa | Ejecución del contrato y autorización del negocio |
| Avisos del Servicio (pagos, cambios, incidentes) | Ejecución del contrato |
| Estadísticas anónimas y agregadas para mejorar el Servicio | Interés legítimo [DECISIÓN DUEÑA] |
| Cumplir órdenes de autoridades competentes | Obligación legal |
| Mensajes comerciales sobre Norexos | **Consentimiento**, que se puede retirar en cualquier momento |

[VERIFICAR: la Ley 172-13 se apoya sobre todo en el **consentimiento** y sus excepciones; el abogado debe confirmar si «interés legítimo» y «ejecución del contrato» encajan en esas excepciones o si hay que pedir consentimiento expreso al registrarse.]

**No vendemos datos personales** ni los usamos para publicidad de terceros.

## 5. Inteligencia artificial

5.1. Cuando un usuario usa el asistente, Norexos envía al proveedor de IA [DECISIÓN DUEÑA: nombre del proveedor] la pregunta y solo los datos de esa empresa que la respuesta necesita, o la imagen o PDF de la factura que se va a leer.
5.2. Se usa el servicio comercial del proveedor, que según su contrato no entrena sus modelos con esos datos y los retiene [VERIFICAR: plazo de retención del proveedor].
5.3. Nunca se envían contraseñas, PIN, tokens de acceso ni datos de tarjetas.
5.4. La IA no toma decisiones automáticas con efectos jurídicos sobre personas: solo propone, y una persona revisa.

## 6. Con quién compartimos datos

| Proveedor | Para qué | Dónde |
|---|---|---|
| Render | Servidores y base de datos | Estados Unidos (región Virginia) |
| [PROVEEDOR DE IA] | Funciones de IA | [PAÍS] |
| [ALMACENAMIENTO DE RESPALDOS] | Respaldos cifrados | [PAÍS] |
| [PROVEEDOR DE CORREO] | Avisos y resúmenes por correo | [PAÍS] |
| Banco del Proveedor | Recibir transferencias | República Dominicana |
| Autoridades competentes | Solo cuando la ley u orden judicial lo exige | República Dominicana |

La lista vigente de proveedores está en el Acuerdo de Tratamiento de Datos.

## 7. Transferencias internacionales

7.1. Los datos se guardan y procesan **fuera de la República Dominicana**, principalmente en **Estados Unidos** (Render, región Virginia) y en los servidores del proveedor de IA.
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
| Registros de facturación del plan | El plazo que exige la ley fiscal [VERIFICAR: Código Tributario, Ley 11-92, plazo de conservación] |
| Bitácoras de seguridad | [DECISIÓN DUEÑA: 12 meses] |

## 9. Seguridad

9.1. Cada empresa está separada con dos cerrojos (en el programa y en la base de datos), con pruebas automáticas en cada cambio del sistema.
9.2. Conexión cifrada (HTTPS), respaldos cifrados, contraseñas con función resumen, permisos por rol, bitácora de acciones sensibles y aprobación de equipos.
9.3. El acceso de soporte es de **solo lectura**, lo activa el negocio, dura **24 horas** y queda registrado.
9.4. **Incidentes:** si un incidente afecta datos, Norexos avisa al negocio afectado sin demora indebida, en un plazo objetivo de [DECISIÓN DUEÑA: 72 horas] desde que lo confirma, con lo que se sabe y lo que se hizo. [VERIFICAR: si la ley dominicana exige avisar a una autoridad o a los titulares, y en qué plazo]

## 10. Sus derechos (acceso, rectificación, cancelación y oposición)

10.1. Toda persona puede pedir **acceso** a sus datos, su **rectificación** (corrección o actualización), su **cancelación** (supresión) y **oponerse** a ciertos tratamientos, y retirar un consentimiento dado. [VERIFICAR: artículos de la Ley 172-13 que regulan cada derecho y el plazo de respuesta]

10.2. **Cómo ejercerlos:**
- Si se trata de datos de la cuenta del negocio o de usuarios: escribir a [CORREO DE PRIVACIDAD] indicando nombre, empresa, el derecho que ejerce y una forma de confirmar su identidad.
- Si es cliente, empleado o proveedor de un negocio que usa Norexos: dirigirse a **ese negocio**. Si escribe a Norexos, le pasaremos la solicitud al negocio en [5 días laborables] y le avisaremos.

10.3. **Plazo de respuesta:** [VERIFICAR: plazo legal]; Norexos se compromete a responder en un máximo de [DECISIÓN DUEÑA: 10 días laborables].

10.4. El ejercicio de estos derechos es gratuito.

10.5. Si la respuesta no le satisface, puede acudir a la acción de **hábeas data** ante los tribunales (Constitución, artículo 70) [VERIFICAR] o a la autoridad que resulte competente.

## 11. Menores de edad

Norexos es un servicio para negocios. **No está dirigido a menores de 18 años** y no recogemos a sabiendas datos de menores como usuarios. Si un negocio registra datos de clientes menores, lo hace bajo su responsabilidad y debe contar con la autorización de sus padres o tutores, conforme a la Ley 136-03 (Código para el Sistema de Protección y los Derechos Fundamentales de Niños, Niñas y Adolescentes). [VERIFICAR]

## 12. Cookies

Solo usamos almacenamiento técnico necesario (sesión y preferencias como el idioma). Ver `POLITICA_COOKIES.md`.

## 13. Cambios

Avisaremos los cambios de esta política por correo y dentro del Servicio con al menos 30 días [DECISIÓN DUEÑA], salvo cambios exigidos por ley con plazo menor. Si un cambio requiere nuevo consentimiento, lo pediremos.

## 14. Contacto

[NOMBRE LEGAL] · [DOMICILIO] · [CORREO DE PRIVACIDAD]
