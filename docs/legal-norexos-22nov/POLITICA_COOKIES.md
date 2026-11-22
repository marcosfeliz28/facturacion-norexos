# Política de cookies y almacenamiento en el navegador de Norexos (BORRADOR)

> **Borrador para auditoría, no es asesoría legal.** Redactado el 22-nov-2026 a partir de lo que el código de la rama `producto-nexora` guarda en el navegador. La República Dominicana no tiene, hasta donde sabe el redactor, una ley específica de cookies; se aplican la Ley 172-13 (si algún dato identifica a una persona) y la Ley 126-02. [VERIFICAR]
>
> **Marcas:** `[DATO]` = falta llenar; `[DECISIÓN DUEÑA: …]` = decisión comercial; `[VERIFICAR]` = cita legal por confirmar.

**Proveedor:** [NOMBRE LEGAL] · RNC [RNC] · [DOMINIO] · Contacto: [CORREO DE PRIVACIDAD]
**Versión:** 1.0-borrador · **Vigencia desde:** [FECHA DE VIGENCIA]

## 1. Resumen

**Norexos solo usa cookies y almacenamiento técnico necesarios** para que el sistema funcione y recuerde sus preferencias. **No usa cookies de publicidad, de redes sociales ni de seguimiento de terceros.** **Hoy no usamos analítica ni publicidad**, y el monitoreo de errores está apagado. Por eso no muestra un aviso para aceptar cookies opcionales.

Todas las cookies son **propias** (del mismo sitio de Norexos); no hay cookies de terceros.

## 2. Qué es cada cosa

- **Cookie:** archivo pequeño que el sitio guarda en su navegador y que viaja con cada petición al servidor.
- **Almacenamiento local (localStorage):** datos que el sitio guarda en su navegador y que **no salen de él** salvo que el sitio los lea.
- **Almacenamiento de sesión (sessionStorage):** igual, pero se borra al cerrar la pestaña.

## 3. Cookies que usamos

| Cookie | Para qué | Duración | Tipo | Atributos |
|---|---|---|---|---|
| Cookie de renovación de sesión | Mantener la sesión abierta de forma segura. Solo la lee el servidor en la ruta de autenticación (`/api/auth`); el código de la página no puede leerla. | Hasta 7 días | Necesaria, propia | HttpOnly; Secure en producción; SameSite=Strict; ruta `/api/auth` |
| Cookie de empresa | Recordar a qué empresa pertenece la sesión. Contiene solo un identificador interno de la empresa, no datos personales. | Hasta 7 días | Necesaria, propia | HttpOnly; Secure en producción; SameSite=Strict [VERIFICAR: ruta de la cookie de empresa] |
| Cookie temporal de conexión con Google Drive | Solo en la **versión instalada** del sistema, si el Cliente conecta su propio Drive para respaldos: protege esa conexión contra suplantación. **No está disponible en la versión en la nube.** | Minutos | Necesaria, propia | [VERIFICAR: atributos en el código] |

**Qué significan los atributos:** *HttpOnly* impide que programas en la página lean la cookie; *Secure* hace que solo viaje por conexión cifrada (HTTPS) en producción; *SameSite=Strict* evita que la cookie se envíe desde otros sitios web.

## 4. Almacenamiento en el navegador

| Qué se guarda | Para qué | Dónde |
|---|---|---|
| **Idioma elegido** | Mostrar el sistema en el idioma que usted escogió | localStorage |
| Tema y modo visual (claro/oscuro, acento, vista) | Recordar su preferencia de apariencia | localStorage |
| Impresora elegida | Imprimir recibos en la impresora correcta | localStorage |
| Empresa usada en este equipo | Entrar más rápido a su empresa | localStorage |
| Identificación del equipo | Que el negocio reconozca y apruebe este equipo como caja | localStorage |
| Token de acceso de la sesión | Autorizar sus peticiones mientras la pestaña está abierta | sessionStorage [VERIFICAR: confirmar contra el código que el token no se guarda también en una cookie] |
| Pestaña abierta de configuración | Volver a la misma pestaña | sessionStorage |

## 5. Lo que no usamos

- No usamos Google Analytics, píxeles de Facebook ni herramientas de publicidad.
- **Monitoreo de errores:** hoy está apagado (Sentry no está activo). Si se activa, no se usará para publicidad ni seguimiento, los mensajes se limpiarán de datos personales antes de enviarse, y se avisará en esta política y en la Política de Privacidad. [DECISIÓN DUEÑA: confirmar si se activa y nombrarlo en la Política de Privacidad]

Si en el futuro se agrega alguna cookie o almacenamiento no necesario (por ejemplo, de estadísticas o marketing), **se avisará en el Servicio, se actualizará esta política y se pedirá su consentimiento antes** [DECISIÓN DUEÑA: el borrador anterior prometía pedir siempre el consentimiento; un redactor lo limitó a «cuando corresponda»] [VERIFICAR: alcance de la exigencia de consentimiento según la Ley 172-13 y la Ley 126-02].

## 6. Cómo borrarlas

Puede borrar las cookies y el almacenamiento desde la configuración de su navegador. Si lo hace, tendrá que entrar de nuevo, volver a elegir idioma y preferencias, y es posible que el negocio tenga que **aprobar otra vez el equipo** como caja.

## 7. Cambios

Avisaremos los cambios de esta política dentro del Servicio. Fecha de la última actualización: [FECHA DE VIGENCIA].
