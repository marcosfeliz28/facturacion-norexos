# Guía para auditar el paquete legal de Norexos con 3 IA

> Para la dueña. Redactada el 22-nov-2026. Pasos: 1) llenar lo que se pueda de la lista final; 2) pegar **la misma pregunta** en Gemini, DeepSeek y ChatGPT con los 6 documentos; 3) juntar las 3 tablas; 4) llevar al abogado el paquete, las 3 tablas y la lista de pendientes. **Las IA no sustituyen al abogado**: sirven para que llegue con menos errores y la consulta salga más corta.

## 1. Qué pegar

Los documentos están en `docs/legal/producto/`:

1. `CONTRATO_SUSCRIPCION_SAAS.md` (manda sobre los demás)
2. `ACUERDO_TRATAMIENTO_DATOS.md`
3. `TERMINOS_DE_SERVICIO.md`
4. `POLITICA_USO_ACEPTABLE.md`
5. `POLITICA_PRIVACIDAD.md`
6. `POLITICA_COOKIES.md`

**Cómo pegarlos:** primero la pregunta de la sección 2, y luego cada documento entre estas marcas:

```
=== INICIO: NOMBRE_DEL_ARCHIVO.md ===
(texto completo)
=== FIN: NOMBRE_DEL_ARCHIVO.md ===
```

Si la IA dice que el texto es muy largo, mande la pregunta y los documentos en varios mensajes y escriba al final «Ya están los 6 documentos, responde ahora».

**Consejos:**
- Use la versión más capaz de cada IA, con búsqueda en internet activada si la tiene (para verificar leyes).
- Abra una conversación nueva para cada IA y no mezcle temas.
- No pegue datos reales de clientes ni contraseñas. Los documentos no tienen ninguno.
- Guarde cada respuesta completa (copiar y pegar en un archivo) con el nombre de la IA y la fecha.

## 2. La pregunta (igual para las 3)

Copie todo lo que está dentro del recuadro:

```
Actúa como abogado dominicano experto en contratos tecnológicos, protección de
datos personales, comercio electrónico y derecho del consumidor. Te voy a pasar
6 documentos en borrador del software «Norexos»: un sistema de punto de venta e
inventario en la nube (SaaS) con asistente de inteligencia artificial, vendido
por suscripción mensual en pesos dominicanos a negocios pequeños y medianos de
la República Dominicana. Cobro por transferencia bancaria verificada; servidores
en Estados Unidos (Render, región Virginia); proveedor de IA externo. El sistema
Asigna NCF B01/B02 de los rangos que el Cliente autorizó ante la DGII; NO emite e-CF.

Los textos entre corchetes ([NOMBRE LEGAL], [DECISIÓN DUEÑA: ...], etc.) son
datos pendientes: no los cuentes como errores, salvo que la decisión propuesta
sea ilegal o riesgosa. Las marcas [VERIFICAR] son citas legales que necesitan
confirmación.

Haz lo siguiente, documento por documento:

1. CUMPLIMIENTO: revisa cada documento contra la ley dominicana vigente, en
   especial: Constitución (arts. 44 y 70), Ley 172-13 de protección de datos
   personales, Ley 126-02 de comercio electrónico, documentos y firmas
   digitales (y su reglamento), Ley 358-05 de protección al consumidor (y si
   aplica a negocios que contratan para su actividad), Código Civil
   (contratos, responsabilidad, fuerza mayor), Ley 53-07 de crímenes de alta
   tecnología, Ley 65-00 de derecho de autor, Ley 20-00 de propiedad
   industrial, Ley 155-17 de lavado de activos, Ley 32-23 de facturación
   electrónica y normas de la DGII sobre ITBIS y comprobantes fiscales.
2. RIESGOS: lista los riesgos legales para el proveedor y para el cliente.
3. CLÁUSULAS FALTANTES: lo que un contrato SaaS dominicano de este tipo
   debería tener y no tiene.
4. CLÁUSULAS ABUSIVAS O NULAS: lo que un juez o Pro Consumidor podría anular
   o considerar abusivo en un contrato de adhesión.
5. CONTRADICCIONES: diferencias entre documentos (plazos, precios, días,
   papeles de responsable y encargado, derechos, jurisdicción, etc.).
6. VERIFICACIÓN DE CITAS: para CADA ley y artículo citado (con o sin
   [VERIFICAR]) di si el número de ley, el nombre y el artículo son correctos
   y si dicen lo que el documento afirma. Si no estás seguro, dilo claramente
   y no inventes números de artículo. Si usas internet, da la fuente.
7. DECISIONES DE LA DUEÑA: para cada [DECISIÓN DUEÑA], di si el valor
   propuesto es razonable y legal, y qué recomiendas.

FORMATO DE RESPUESTA:
- Una sola tabla en Markdown con estas columnas exactas:
  | Documento | Cláusula | Problema | Gravedad | Propuesta |
- Gravedad: Alta (puede anular la cláusula, generar multa o demanda),
  Media (riesgo o confusión importante), Baja (redacción o mejora).
- En «Propuesta» escribe el texto sugerido de la cláusula, listo para pegar.
- Ordena la tabla de mayor a menor gravedad.
- Después de la tabla: (a) una segunda tabla solo con la verificación de
  citas: | Documento | Cita | ¿Correcta? (Sí / No / No seguro) | Corrección y
  fuente |; (b) un resumen de 5 líneas con lo más urgente.
- Escribe en español claro, sin jerga innecesaria.
- No des por buena una cita solo porque está en el documento.
```

## 3. Cómo juntar las 3 respuestas

1. Haga una tabla nueva con las columnas: **Documento | Cláusula | Problema | Gravedad | Gemini | DeepSeek | ChatGPT | Propuesta elegida**.
2. Marque con «Sí» qué IA señaló cada problema.
3. **Prioridad para el abogado:**
   - Lo que señalan **2 o 3 IA** con gravedad Alta: primero.
   - Lo que señala **solo una** IA: se le pregunta al abogado si es real; no se cambia todavía.
   - **Citas de ley:** si las IA no coinciden sobre un artículo, se queda marcado [VERIFICAR] para el abogado. No cambie un número de artículo solo porque una IA lo dijo.
4. Si quiere, puede pedirle a Claude que junte las tres tablas y aplique en los documentos solo los cambios en que coincidan, dejando el resto marcado.

## 4. Lista de marcadores pendientes para la dueña

### 4.1. Datos de identidad (llenar en todos los documentos)

| Marcador | Qué poner |
|---|---|
| [NOMBRE LEGAL] | Nombre legal de la empresa o persona que vende Norexos |
| [RNC] | RNC del proveedor |
| [DOMICILIO] | Dirección legal |
| [REPRESENTANTE] y [CARGO DEL REPRESENTANTE] | Quién firma por el proveedor y en qué calidad |
| [CORREO DE SOPORTE] | Correo de soporte y avisos |
| [CORREO DE PRIVACIDAD] | Correo para derechos de datos (puede ser el mismo de soporte) |
| [CUENTA BANCARIA] | Banco, tipo y número de cuenta para transferencias |
| [DOMINIO] | Dirección web del servicio |
| [FECHA DE VIGENCIA] | Fecha desde la que rigen los documentos |
| [CIUDAD] / [FECHA] | Lugar y fecha de firma en papel |

Los marcadores del Cliente ([NOMBRE O RAZÓN SOCIAL DEL CLIENTE], [RNC/CÉDULA DEL CLIENTE], [DOMICILIO DEL CLIENTE], [REPRESENTANTE DEL CLIENTE], [PLAN]) se llenan con cada cliente; no son pendientes.

### 4.2. Proveedores

| Marcador | Qué poner |
|---|---|
| [PROVEEDOR DE IA] / [PAÍS] | Empresa de IA que usa el asistente y dónde procesa |
| [PROVEEDOR DE CORREO] / [PAÍS] | Servicio que envía los correos |
| [ALMACENAMIENTO DE RESPALDOS] / [PAÍS] | Dónde se guardan los respaldos, si no es Render |
| [MONITOREO DE ERRORES] | Si se activa Sentry u otro, o borrar la fila |
| [LISTA: …] en el Acuerdo de Tratamiento de Datos | Confirmar la lista completa de subencargados |

### 4.3. Decisiones comerciales (valor propuesto entre paréntesis)

| # | Decisión | Propuesta | Dónde aparece |
|---|---|---|---|
| 1 | ¿Precios con ITBIS incluido o más ITBIS? | — (decidir) | Contrato 4.2, Términos 3.2 |
| 2 | ¿Se ofrece pago anual = 10 meses? ¿Reembolso parcial si se va antes? | — | Contrato 4.6 |
| 3 | Subir de plan: ¿prorrateo o mes completo? | — | Contrato 4.7 |
| 4 | Aviso de cambio de precios, términos y políticas | 30 días | Contrato 4.8 y 18.1; Términos 3.6 y 16.1; Privacidad 13; Uso aceptable 11 |
| 5 | Solo lectura tras prueba no pagada | 30 días | Contrato 5.3; Términos 4.2; Privacidad 8 |
| 6 | Día límite de pago | Día 5 del mes | Contrato 6.2; Términos 5.1 |
| 7 | Período de gracia en mora | 7 días | Contrato 7.2; Términos 6 |
| 8 | ¿Sin intereses por mora? | Sin intereses | Contrato 7.3; Términos 6.1 |
| 9 | Plazo para reactivar tras el pago | 1 día laborable | Contrato 7.4; Términos 6.2 |
| 10 | Suspensión máxima antes de terminar | 60 días + 15 de aviso | Contrato 7.5; Términos 6.3 |
| 11 | Preaviso si Norexos termina sin causa | 60 días | Contrato 8.3 |
| 12 | Objetivo de disponibilidad | 99.5 % mensual | Contrato 9.1; Términos 11.1 |
| 13 | ¿La caja vende sin internet en la versión nube? | — (confirmar o borrar) | Contrato 9.4 |
| 14 | Crédito por caída | 10 % por punto, tope 50 % | Contrato 9.5 |
| 15 | Frecuencia y rotación de respaldos | Diario, 30 días | Contrato 9.6; Términos 7.3; Privacidad 8; Acuerdo 10.2 |
| 16 | ¿Restauración puntual a pedido como servicio aparte? | — | Contrato 9.6 |
| 17 | Canales y horario de soporte | — | Contrato 10.1; Términos 10.1 |
| 18 | Tiempos de respuesta de soporte | 4 h / 1 día / 2 días | Contrato 10.2 |
| 19 | ¿Usar estadísticas anónimas? | Sí, agregadas | Contrato 13.6; Privacidad 4 |
| 20 | Años de confidencialidad tras el contrato | 3 años | Contrato 13.7 |
| 21 | Formato de exportación | CSV/Excel/JSON | Contrato 15.1 |
| 22 | Solo lectura tras la baja para exportar | 90 días | Contrato 15.2; Términos 15.2; Privacidad 8; Acuerdo 10.1 |
| 23 | Tope de responsabilidad | Lo pagado en 12 meses | Contrato 16.3; Términos 14.2 |
| 24 | ¿Datos personales fuera del tope o con tope mayor? | Fuera del tope | Contrato 16.5 |
| 25 | Registrar la marca Norexos en ONAPI | — | Contrato 21.1 |
| 26 | ¿Versión instalada fuera de este contrato (anexo aparte)? | Sí, fuera | Contrato 3.3 |
| 27 | Aviso de incidentes al Cliente | 72 horas | Privacidad 9.4; Acuerdo 9.1 |
| 28 | Plazo de respuesta a derechos de datos | 10 días laborables | Privacidad 10.3 |
| 29 | Conservación de bitácoras de seguridad | 12 meses | Privacidad 8 |
| 30 | Auditoría del Cliente una vez al año | Sí, con 30 días de aviso | Acuerdo 11.2 |
| 31 | ¿Uso solo en República Dominicana o también otros países? | Solo RD | Uso aceptable 2.1 |

### 4.4. Citas legales marcadas [VERIFICAR] (para el abogado)

| # | Cita o tema | Documentos |
|---|---|---|
| 1 | ITBIS para servicios de software en la nube: Código Tributario (Ley 11-92), título III, y tasa vigente del 18 % | Contrato 4.2 |
| 2 | Ley 32-23 de Facturación Electrónica y calendario de obligatoriedad de e-CF | Contrato 12.2; Términos 9.1 |
| 3 | Requisitos de la Ley 172-13 para transferencias internacionales | Contrato 13.5; Privacidad 7.4; Acuerdo 7.3 |
| 4 | Términos y retención del proveedor de IA | Contrato 14.4; Privacidad 5.2 |
| 5 | Plazo de conservación de registros contables y fiscales del proveedor (Código Tributario y Código de Comercio) | Contrato 15.3; Privacidad 8; Acuerdo 10.3 |
| 6 | Validez de cláusulas limitativas de responsabilidad (Código Civil, arts. 1147, 1150 y 1152) en contratos de adhesión | Contrato 16.5; Términos 14.3 |
| 7 | Validez de la aceptación tácita de modificaciones | Contrato 18.3 |
| 8 | Jurisdicción: Distrito Nacional y si conviene mediación o arbitraje (Cámara de Comercio y Producción de Santo Domingo) | Contrato 20.2; Términos 17.2 |
| 9 | Alcance de la Ley 358-05 a negocios que contratan para su actividad; artículos sobre contratos de adhesión y cláusulas abusivas | Contrato 20.3; Términos 17.3 |
| 10 | Artículos de la Ley 126-02 y del Decreto 335-03 sobre validez de la aceptación electrónica; si basta la casilla o conviene firma digital | Contrato 22.1; Términos 18 |
| 11 | Nombre oficial completo de la Ley 172-13 y artículos 44 y 70 de la Constitución | Privacidad 1.1 y 10.5 |
| 12 | Qué partes de la Ley 172-13 aplican a un proveedor SaaS y si existe autoridad de control general | Privacidad 1.2 |
| 13 | Si la Ley 172-13 admite «interés legítimo» y «ejecución del contrato» como excepciones al consentimiento | Privacidad 4 |
| 14 | Obligación legal de notificar incidentes de seguridad (a autoridad o titulares) y plazo | Privacidad 9.4; Acuerdo 9.3 |
| 15 | Artículos de la Ley 172-13 sobre acceso, rectificación, cancelación y oposición, y plazo legal de respuesta | Privacidad 10.1 y 10.3 |
| 16 | Ley 136-03 y datos de menores | Privacidad 11 |
| 17 | Artículos de la Ley 172-13 sobre tratamiento por cuenta de terceros, seguridad y secreto; definición de datos sensibles; responsabilidad del encargado que se desvía | Acuerdo (encabezado, 2, 12.2) |
| 18 | Si la función de respaldo a Google Drive del Cliente está activa en la nube | Acuerdo 6.2 |
| 19 | Artículos aplicables de la Ley 53-07 y alcance de la promesa de no demandar a quien reporte fallas de buena fe | Uso aceptable 4 y 10 |
| 20 | Si Norexos o sus clientes pueden ser sujetos obligados según la Ley 155-17 | Uso aceptable 8.2 |
| 21 | Si existe norma dominicana específica sobre cookies | Cookies (encabezado) |

**Citas usadas sin [VERIFICAR]** (el redactor las considera seguras, pero las IA y el abogado igual deben comprobarlas): Código Civil arts. 1101, 1108, 1134 (contratos), 1148 (fuerza mayor) y 1184 (condición resolutoria tácita); nombres y números de las leyes 172-13, 126-02, 358-05, 53-07, 65-00, 20-00 y 155-17.
