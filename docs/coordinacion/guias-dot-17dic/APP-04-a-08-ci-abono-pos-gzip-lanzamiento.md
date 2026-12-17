# APP-04 a APP-08 · Tareas menores y de cierre (Norexos)

Lee `00-LEEME-REGLAS-Y-ORDEN.md` antes. Estas cinco son más cortas; igual se entregan una por una, con su reporte.

---

## APP-04 · CI sin duplicados (propuesta; espera aprobación de Marcos)

Rama de referencia: `claude/ci-sin-duplicados` c315bb570 (quita el disparo `pull_request` de `.github/workflows/ci.yml`). **No la empujes ni la muevas.**

1. Lee el diff de esa rama contra `nexora-cloud` (hay 12 archivos distintos; la parte de CI es solo el workflow, el resto es documentación) y confirma qué cambia **exactamente** en el workflow.
2. Revisa los riesgos: ¿algún flujo depende de que corra en PR (revisiones de ramas `dot/*`, fusiones)? ¿`concurrency` con `cancel-in-progress` puede cancelar un CI de un SHA que Marcos necesita ver completo para publicar? Una regla de publicación exige los **3 CI en verde sobre el SHA exacto**: nunca debe cancelarse el CI de la punta de `nexora-cloud` ni de una rama candidata a publicar.
3. Entrega un informe corto: qué cambia, riesgos, y una versión recomendada (por ejemplo: sin `pull_request`, `concurrency` por rama que cancele solo corridas **anteriores del mismo ref** y nunca en `nexora-cloud`).
   No toques `.github/workflows/**` en ninguna rama que vayas a empujar; es de Norexos 1.

---

## APP-05 · Revertir abono (`claude/revertir-abono` 58e12cd13)

1. **No muevas la rama.** Dile a Norexos 1 el resultado del CI por SHA exacto (los 3: `verify`, `windows-installer`, `render-images`). Si alguno falló, no re-empujes: describe qué falló (job, paso, error) y si es la prueba intermitente de APP-03.
2. Lee el diff como revisor de dinero: la reversión de un abono debe (a) exigir permiso y motivo, (b) dejar bitácora, (c) restar el abono del saldo del cliente y de la caja de forma consistente, (d) ser **idempotente** (dos clics no revierten dos veces), (e) no tocar precios ni inventario. Reporta lo que confirmes y lo que no.
3. **No ejecutes la reversión contra datos reales.** Después de publicar, Norexos 2 revierte los abonos de la clienta con el sí de la dueña.

---

## APP-06 · Paquete POS completo: lista de humo (`claude/pos-candidato` f98185d50)

Contiene: renovación de sesión, categorías, tema oscuro, pistola de códigos de barras. Exige publicar la **API primero** y la web después, con **0 cajas abiertas**.

1. Rama `dot/pos-humo`. Escribe `docs/coordinacion/HUMO_POS_17DIC.md`: lista de verificación para **después** de publicar (cada punto con el comando o la pantalla exacta y el resultado esperado): salud de la API; inicio de sesión; la sesión se renueva sin sacar a la cajera a mitad de venta; una venta de prueba **en el entorno de pruebas** (nunca en producción) con pistola; filtro por categorías; tema oscuro legible (contraste ≥ 4.5:1) en caja, cierre y reportes; 320 px sin desbordes.
2. Escribe también el **plan de vuelta atrás** (rollback): SHA anterior de API y web (web en vivo hoy: `2141a2fc`), pasos en Render, y qué mirar para decidir volver.
3. Si encuentras con una auditoría con navegador (skill/guía `auditoria-usuario`, **solo lectura**: nunca cobrar ni cerrar caja) un fallo real, repórtalo con captura y pasos; no cambies el candidato.

---

## APP-07 · Gzip de scripts de lectura de claude-nube (260ddc096, solo local)

1. Rama `dot/claude-nube-gzip` desde `origin/nexora-cloud`. Ese commit existe solo en la máquina de Norexos 1; si no lo tienes, reconstruye el objetivo: los scripts de lectura de `docs/coordinacion/claude-nube/` piden las respuestas del API con compresión gzip (`Accept-Encoding: gzip` y descompresión), para reducir tiempo y datos.
2. Cambio mínimo, solo scripts de lectura (**no** `entrar.py` si no hace falta; no imprimas ni registres credenciales). Prueba con una respuesta simulada (no contra producción).
3. Entrega rama y SHA; Norexos 1 decide la fusión.

---

## APP-08 · Lista de lanzamiento de Norexos 2026 (solo documento)

Escribe `docs/coordinacion/LANZAMIENTO_NOREXOS_2026.md` para que Marcos decida si se publica este año. Una tabla, sin relleno:

- Qué ya está en vivo y qué falta publicar (usa el estado de `00-LEEME`), con el orden de publicación.
- Por cada pieza: ¿CI 3/3 sobre el SHA exacto? ¿revisión de dinero? ¿revisión de seguridad? ¿rollback listo? ¿depende de Marcos (qué decisión)?
- Bloqueos que son **solo de Marcos**: elección de captura del terminal compartido (APP-01), umbral de la prueba (APP-03), aprobación de CI duplicado (APP-04), cifras en RD$ / contacto / dominio de la página de venta (WEB-06), verificación del dominio en Resend (WEB-05), verificación del número y revisión legal de cuentas (APP-02).
- Lo que **no** se publicará este año aunque todo salga bien (cuentas por WhatsApp: apagadas) y por qué.
- Fecha tope realista para cada publicación antes del 31-dic, respetando que `verify` tarda ≈ 50 min y que la cola de CI es de un trabajo a la vez.
