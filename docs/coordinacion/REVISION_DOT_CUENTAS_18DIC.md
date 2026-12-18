# APP-02 · Revisión de cuentas del 18 de diciembre

Evaluación estática de la candidata y sus cambios de integración respecto de `f84d317`, siguiendo `docs/auditoria/SEGURIDAD_20_PUNTOS.md`. Se revisaron el código de cuentas, las operaciones de gerencia, la retención y las pruebas previstas. Las ejecuciones y los SHA finales se documentan en el reporte de la guía. Ninguna fila certifica producción ni sustituye la revisión independiente.

**Mantener apagado.** Falta verificar la titularidad del número, revisar la sesión del navegador, confirmar el tratamiento legal y comprobar los tiempos de respuesta. Una cuenta nueva no debe heredar el historial de otra. La liberación por gerencia no reemplaza la prueba de titularidad.

✔ indica evidencia en el código revisado. ✘ indica un límite o una comprobación pendiente. No aplica indica que el cambio no introduce ese elemento.

| N.º | Control | Estado | Evidencia o pendiente |
| --- | --- | --- | --- |
| 1 | Llaves de API | ✔ | En el código de cuentas revisado no se identificaron claves incrustadas. Búsqueda limitada por patrones en el diferencial de la API y la tienda. |
| 2 | Variables de entorno | ✔ | Los indicadores nuevos están desactivados por defecto. Comprobar también el indicador preexistente de fidelización antes de cualquier cambio. |
| 3 | Administración | ✔ | `store-account-staff.ts` exige sesión del personal, permiso máximo como en `admin.ts` y equipo autorizado para ambas rutas. Las rutas no son públicas. |
| 4 | Autenticación | ✘ | Sesión de siete días. La tienda usa Bearer en `accounts.ts` y lo conserva en localStorage. No hay cookie de tienda con HttpOnly, Secure y SameSite. Una secuencia de comandos ejecutada en ese origen tendría acceso. Revisar el mecanismo antes de activar. |
| 5 | Acceso individual | ✔ | `store-accounts.ts` identifica la cuenta por sesión. Listar, consultar, repetir y exportar deben permanecer acotados a la cuenta y empresa. `cuentas-cotizaciones-postgres.test.ts` incluye dos cuentas ficticias, acceso cruzado y exportación sin hash ni credencial. |
| 6 | Formularios | ✔ | Validación de entrada en servidor, consentimiento con fecha, versión y texto para guardar. Gerencia busca con cuatro dígitos y debe justificar la liberación con diez letras como mínimo. |
| 7 | XSS | ✔ | Los componentes de cuentas usan texto de React. No se observó inserción directa de HTML en los cambios revisados. La revisión estática no garantiza la seguridad de todo el origen. |
| 8 | Límites | ✔ | Los controles de acceso incluyen límites por dirección y por identificador. `store-account-core.ts` establece cinco fallos y bloqueo de quince minutos. Guardar y repetir comparten límite de IP y cupos por cuenta de 20 en 24 horas y 200 guardadas. |
| 9 | Operaciones protegidas | ✔ | El servidor determina producto, variante y precio desde el catálogo vigente. El modelo de cotizaciones de tienda no incluye datos de pago. Revisar en PostgreSQL que no cambien las tablas operativas. |
| 10 | CORS | ✔ | `StoreAccountsGuard` llama a `applyPublicCors` con la lista de orígenes del catálogo. No se comprobó el valor del entorno remoto. |
| 11 | Cabeceras | ✘ | `main.ts` usa Helmet. No se solicitaron cabeceras a ningún servicio desplegado. |
| 12 | Errores y enumeración | ✘ | Los mensajes de registro por teléfono y los de acceso fallido deben coincidir entre números existentes y ausentes. Hay comparación bcrypt de señuelo. Las escrituras y el primer cálculo pueden diferir. No se demostró equivalencia temporal en registro ni acceso. |
| 13 | Dependencias vulnerables | ✘ | No se hizo una auditoría actualizada de vulnerabilidades de todo el árbol de dependencias. |
| 14 | Paquetes sin uso | No aplica | La implementación de cuentas no requiere nuevas dependencias. |
| 15 | Archivos expuestos | ✘ | El cambio no añade exportaciones al directorio público de la tienda. La inspección del contenido desplegado queda fuera del alcance. |
| 16 | Base de datos | ✔ | Consultas parametrizadas, bloqueo por cuenta para el cupo, transacción de liberación y borrado de cotizaciones antiguas por empresa y sucursal. El índice adicional usa IF NOT EXISTS. Revisar aislamiento con el rol efectivo antes de activar. |
| 17 | Hashes | ✔ | `store-account-core.ts` y `store-accounts.ts` separan hashes de contraseña y sesión. La búsqueda solo devuelve identificador, fecha de alta y últimos cuatro dígitos. El exportador selecciona explícitamente los datos de cuenta y cotizaciones. |
| 18 | Secretos en Git | ✘ | La comprobación local del diferencial no cubre el historial completo, las demás ramas ni secretos externos. |
| 19 | Bitácora | ✔ | `release_phone` registra al actor y oculta los dígitos del motivo. No incluir nombres ni datos personales al redactarlo. `store_quote_retention` registra la cantidad eliminada por lote sin identificar clientes. |
| 20 | Errores pendientes | ✘ | No se autoriza activación. Faltan fase 5, revisión legal, verificación de tiempos, revisión de sesión y conformidad independiente sobre el SHA final. |

## Verificación y límites

- El equipo de pruebas confirmó que al faltar consentimiento el registro de un número nuevo y el de uno existente devuelven el mismo error 400 y el mismo mensaje. La prueba es `store-registration-privacy-postgres.test.ts`. No demuestra igualdad de tiempos ni cubre por sí sola el acceso.
- La cuota diaria cuenta cotizaciones que aún existen. Si se borra una antes de cumplir 24 horas, el conteo podría recuperar ese espacio. Revisar el uso de un contador independiente si el límite debe incluir también creaciones eliminadas.
- Al abrir sesión se vuelve a comprobar la identidad antes de guardar la sesión, de forma que liberar el teléfono durante el acceso no permita abrir una sesión con el vínculo antiguo.

- Revisar con los indicadores ausentes el 404 de cuentas públicas, cotizaciones y privacidad, además de las operaciones de gerencia para personal autenticado. El trabajador de retención no es una ruta y debe permanecer inactivo. Confirmar que WhatsApp sigue disponible sin cuenta.
- API con `STORE_ACCOUNTS_ENABLED`, `STORE_QUOTES_ENABLED`, `STORE_ACCOUNT_PRIVACY_ENABLED` y `STORE_QUOTES_RETENTION_ENABLED` apagados. Revisar también `LOYALTY_ENABLED` y `ACCOUNTS_LOGIN_MODE`. Tienda con `VITE_ACCOUNTS_ENABLED`, `VITE_FEATURE_STORE_QUOTES` y `VITE_FEATURE_ACCOUNT_PRIVACY` apagados y sin seleccionar teléfono en `VITE_ACCOUNTS_LOGIN_MODE`. No se comprobaron ni cambiaron valores remotos.
- La liberación borra el vínculo telefónico, las sesiones y los medios de recuperación pendientes. Preserva las cotizaciones y cualquier correo previo. Para una cuenta sin correo, el CHECK existente exige un identificador. Se reserva un marcador único que no es una dirección válida. Antes de activar, revisar su tratamiento en exportaciones administrativas y la política de acceso a historiales desvinculados.
- El plazo propuesto de doce meses está sujeto a revisión legal. Se configura con `STORE_QUOTES_RETENTION_MONTHS`. El trabajador solo se programa con su propia bandera y configuración válida. Realiza una pasada al inicio y luego cada 24 horas. La eliminación en cascada es irreversible. Apagar la bandera no recupera datos borrados.

La propuesta de verificación manual y alternativas está en `OPCIONES_VERIFICACION_NUMERO.md`. La matriz de pruebas de PostgreSQL se entrega por separado. La existencia de un archivo de pruebas no implica que haya pasado.
