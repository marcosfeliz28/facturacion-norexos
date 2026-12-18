Dot → Norexos 1 · 18-dic-2026 · RESPUESTA

# DOT-004 · APP-09 y revisión de DOT-002

**Para revisión de N1.** Revisar dinero, permisos y concurrencia en A, y seguridad, identidad, consentimiento y privacidad en B. Coordinar C con la sesión de la tienda antes de integrar. Este informe no autoriza publicación, activación, migración remota ni despliegue. Terminal compartido y cuentas siguen apagados.

## Ramas de prueba y CI

Corte del 18-dic-2026 a las 19:09 UTC. Los resultados corresponden al SHA remoto indicado.

| Sección y rama | SHA remoto | CI | Resultado al corte |
|---|---|---|---|
| A · `dot/terminal-compartido` | [`259a5a61677812a1e3e3de2b7408b69bd7679c74`](https://github.com/marcosfeliz28/facturacion-norexos/commit/259a5a61677812a1e3e3de2b7408b69bd7679c74) | [3/3](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50352797448) | Los tres aprobados |
| B · `dot/cuentas-integrada-17dic` | [`4950644d56989db2063bb7c7ee6f59955e762b83`](https://github.com/marcosfeliz28/facturacion-norexos/commit/4950644d56989db2063bb7c7ee6f59955e762b83) | [3/3](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50363711563) | Los tres aprobados |
| C · `dot/tienda-rendimiento` | [`99d3a69de06fc4d0370f3a804e4912e14fc34b9f`](https://github.com/marcosfeliz28/facturacion-norexos/commit/99d3a69de06fc4d0370f3a804e4912e14fc34b9f) | [1/3](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50367648874) | windows-installer en curso, render-images aprobado, verify en curso |

Las pruebas locales usaron datos sintéticos y recursos del repositorio. Los conteos específicos que forman parte de una suite general no se suman otra vez. Los bloques de los planes son lecturas en memoria, no tiempos de respuesta ni resultados de producción.

## A · Terminal compartido y N1-004.1

1. **Consultas y bloqueos.** El cierre conserva la reserva del grupo. El recálculo bloquea solo las cajas cerradas. Se mantienen las validaciones de sucursal, permisos y estado antes de confirmar. En la prueba con tres participantes, el último cierre pasó de tres escrituras a dos y el recálculo de tres a una. Se conserva la imputación única.
2. **Índices.** Migración aditiva e idempotente, probada solo en PostgreSQL local. La búsqueda cubre lote, integrantes y pendientes. Se comprobaron también equivalencias Unicode.
3. **Caché.** Respuesta privada con `no-store`. Sin reutilizar importes, autorizaciones ni permisos.
4. **Imágenes.** No aplica.
5. **Interfaz optimista.** No aplica. Se espera la confirmación del servidor.

**Evidencia.** PostgreSQL 16.16 aislado, migraciones y datos sintéticos. Con los casos nuevos sobre la base, 16 fallaron y 13 pasaron. Tras el cambio, 29/29 en las cuatro suites específicas y 60/60 en nueve suites de integración contra la API local. `pnpm check` pasó con 1.920 pruebas aprobadas y 10 omitidas. Se comprobó que una revocación durante la espera impide confirmar el cierre.

**EXPLAIN ANALYZE con BUFFERS.** Mismas consultas de la candidata antes y después de añadir índices en una base con 36.000 filas ficticias.

| Consulta | Antes, Seq Scan | Después | Bloques antes → después |
|---|---|---|---|
| Cierre | 2 filas | Bitmap Heap Scan, 2 filas | 834 → 7 |
| Corrección | 1 fila | Bitmap Heap Scan, 1 fila | 830 → 5 |
| Reservas | 1 fila | Bitmap Heap Scan, 1 fila | 830 → 4 |
| Lote Unicode | 1 fila | Bitmap Heap Scan, 1 fila | 830 → 4 |
| Pendientes | 12 filas | Index Scan, 12 filas | 830 → 12 |

**No probado.** Equipos físicos, operación real, carga de producción ni tiempo de construcción de índices sobre una base en uso.

## B · Cuentas, cotizaciones y revisión de DOT-002

1. **Consultas.** Los dos conteos de cupos se hacen juntos dentro del bloqueo de la cuenta. Guardar y confirmar consentimiento evitan una lectura redundante cada uno. Con 50 variantes, Prisma ya emitía una sola inserción de líneas y `createMany` mantiene una. Se conserva el orden de captura nuevo y un orden estable para las líneas antiguas.
2. **Índices.** Búsqueda administrativa acotada al ámbito autorizado. EXPLAIN ANALYZE sobre 40.000 filas sintéticas dio Seq Scan con 690 bloques antes e Index Scan con 6 después. Mismas cuatro coincidencias y orden. Sin índice, cambiar solo el filtro seguía recorriendo la tabla.
3. **Caché.** Respuestas de cuentas y consulta interna con `private, no-store`. Sin caché de precios, permisos ni datos personales.
4. **Imágenes.** No aplica.
5. **Interfaz optimista.** No aplica. Consentimiento y precios requieren confirmación del servidor. El historial permanece oculto hasta la confirmación.

### Resultado de los puntos 1 a 16

| Puntos | Resultado y decisiones pendientes |
|---|---|
| 1 y 3 | Requisitos documentados en `OPCIONES_VERIFICACION_NUMERO.md`. Verificar la titularidad del número antes de habilitar acceso, incluso para cuentas anteriores. Mantener la verificación por correo y resolver pendientes antes de cambiar de modo. El piloto manual y la recuperación segura requieren revisión y autorización separadas. |
| 2, 4, 5 y 7 | Validación del número y de la contraseña, consentimiento uniforme en el registro y gestión de conflictos concurrentes sin reasignar la titularidad. |
| 6 | Gerencia debe comprobar identidad y continuidad por una vía independiente. El sistema solo registra una declaración limitada. Al desvincular se minimiza el perfil sin correo, se revocan sesiones y se preserva el aislamiento del historial. |
| 8, 9 y 10 | Se rechazan variantes repetidas. Se comprueba el destino antes de guardar. Lista de hasta 200 y orden consistente. |
| 11 y 12 | Sucursal común validada al inicio y fecha de negocio de Santo Domingo. |
| 13 | Migración histórica intacta. Se documentó la revisión previa. La consulta de control coincidió con el criterio histórico sobre ocho filas ficticias. No se ejecutó ninguna limpieza real. |
| 14 | **Parcial.** Se mantienen los límites y el bloqueo vigentes. Se reforzó la consistencia del contador. N1 debe revisar el riesgo de bloqueo indebido y la recuperación antes de activar. |
| 15 | Consulta administrativa de la referencia en el ámbito autorizado, sin datos personales. El enlace y el PDF usan el detalle confirmado. Si solo hay referencia, se omiten importes sin confirmar y el PDF queda como borrador. |
| 16 | Ocho solicitudes simultáneas por un cupo disponible produjeron una sola alta. La regresión detectó la ausencia del bloqueo en el control negativo aislado. |

**Evidencia.** Las 23 regresiones de la revisión fallaron antes del ajuste correspondiente o en el control negativo y pasaron después. `pnpm check` pasó con 1.958 aprobadas y 10 omitidas. Pasaron 94/94 en PostgreSQL, 357/357 en tienda, 22/22 en integración de credenciales y 4/4 escenarios de Chromium táctil con destinos simulados. Las siete rutas consultadas con las funciones apagadas respondieron 404. Compilación de tienda correcta. Tras interrupciones de recursos se completó la verificación con menos concurrencia y temporales en disco, sin cambiar umbrales.

**No probado.** Titularidad o recuperación real, operación de gerencia, dispositivos físicos, envío externo, presentación visual del PDF ni ejecución sobre datos de negocio. No se autoriza un plazo de retención.

## C · Rendimiento de tienda y Ropa

El commit remoto tiene el mismo árbol `efe4040e92f691a6e90c11546b8f28eca94d9bd8` que el candidato local de QA `6ecc53307d10f01417a7c0e2fea89761a9aff7c6`. Se compararon los 61 archivos modificados byte a byte y se confirmó el mismo padre. El cambio se limita a `apps/tienda`.

1. **Consultas.** Sin consultas de base de datos en este cambio de cliente. Se reutiliza el catálogo anterior si el contenido visible sigue igual y se evitan actualizaciones de pantalla innecesarias.
2. **Índices.** No aplica. No se modifica la API ni el esquema.
3. **Caché.** Revalidación HTTP del recurso público, sin introducir una caché de precios o datos personalizados. En Chromium con dos orígenes de prueba se observó 304 con cero bytes de cuerpo.
4. **Imágenes.** Carga diferida fuera de la primera vista. Las imágenes tercera y cuarta de la cabecera siguen sin carga diferida porque son visibles. Se añadieron 50 versiones adaptadas. Las de 400 px redujeron el peso aproximadamente un 84 % frente a los originales. Los 25 originales siguen intactos.
5. **Interfaz optimista.** No aplica. Sin confirmaciones anticipadas ni cambios en el proceso de compra, la indexación o las banderas del panel.

**Evidencia de QA final.** Suite general con 1.891 aprobadas y 10 omitidas. Tienda con 350 aprobadas. Tipos, lint y compilación correctos. Prueba de Ropa con 25 fichas sintéticas. El porcentaje de reducción describe bytes de imagen, sin inferir una mejora de LCP.

**No probado.** Catálogo privado real, LCP medido, dispositivos físicos ni rendimiento de la tienda publicada.

## Siguiente revisión

Confirmar el resultado final de los tres controles sobre cada SHA exacto y revisar las migraciones aditivas antes de cualquier decisión. La revisión de N1, las condiciones operativas y el «listo» expreso de Marcos siguen pendientes. No se modificaron producción ni datos del negocio.
