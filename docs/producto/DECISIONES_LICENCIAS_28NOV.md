# Decisiones de Marcos sobre licencias del instalado (28-nov-2026)

Responden las 6 preguntas de `DISENO_SERVIDOR_LICENCIAS.md` (sección 6). Lo marcado «interpretación» lo confirma Marcos al ver el primer resultado.

1. **Aumentar cajas: por plan.** Se cobra como diferencia de plan (planes de `docs/coordinacion/PRECIOS_INSTALADO_23NOV.md`: Autoservicio, Básico, Pro, Premium), no como caja suelta. Las variantes A/B de `PRECIOS_INSTALADO.md` quedan descartadas. El servidor guarda límites explícitos (sucursales, cajas, usuarios), así el precio vive en el plan y no en el código.
2. **Instalación nueva: 7 días gratis y luego se exige la licencia** (decisión de Marcos, 28-nov, corrige la interpretación anterior). Durante los 7 días se puede vender con normalidad; al día 8 sin licencia queda en solo lectura (ventas bloqueadas, como en el punto 3) hasta pegar una licencia válida. Aviso en pantalla desde el día 5 con los días que quedan.
   - Control débil por diseño (sin internet): el inicio de los 7 días se guarda en la base y en un segundo lugar fuera de ella (ProgramData/registro) y, si hay internet, se registra en la central con `installationId`+`deviceHash` para que reinstalar en el mismo equipo no reinicie el plazo.
   - Retroceder el reloj del sistema no debe alargar el plazo: guardar la última fecha vista y no aceptar fechas anteriores.
   - Esto se construye en el paso 4 (cliente); la licencia emitida reemplaza el plazo de prueba.
3. **Licencia revocada: bloquea todo**, como hoy (ventas incluidas). Consecuencias a cuidar: la revocación solo ocurre por acción explícita del operador con motivo y bitácora; una caída del servidor o la falta de internet NUNCA revoca ni bloquea.
4. **Clave privada de firma: en un servicio aparte** (Render), solo firma; la API de la plataforma no la tiene.
5. **Una empresa por cliente.** Cada cliente tiene su empresa (tenantId propio, provisionado en el instalador); la licencia de la instalación define la capacidad de cajas, sucursales y usuarios, y se modifica desde la central de Marcos (panel `/plataforma` → Licencias).
6. **Soporte del segundo año: por plan, 3 mensualidades del plan equivalente** (Marcos confirmó «sí o otras opciones»: Claude nube puede proponer otra opción mejor si la hay). El pago lo confirma el operador antes de emitir la renovación.

## Efecto en el orden de construcción
Se mantiene el orden de `DISENO_SERVIDOR_LICENCIAS.md` §5.2 (6 pasos) con estos cambios: el paso 2 incluye servicio de firma aparte; el paso 4 provisiona `PRODUCT_LOCAL_TENANT_ID` real por cliente; el paso 3 incluye cambiar límites de un cliente desde la central.
