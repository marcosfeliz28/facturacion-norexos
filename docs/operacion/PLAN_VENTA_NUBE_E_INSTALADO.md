# Plan de venta: nube e instalado

**Para:** la dueña (Marcos)
**Fecha:** 28-nov-2026
**Hecho por:** Claude (Haiku 5.5), solo leyendo documentos. No se ejecutó código ni se cambió nada en el producto.

**Fuentes:**
- `docs/piloto/LISTO_PARA_VENDER.md` (rama `origin/claude/instalador-cierre`, 25-oct)
- `docs/producto/PRECIOS_INSTALADO.md` (rama `origin/claude/instalador-cierre`)
- `.claude/skills/norte-nexora/SKILL.md` (rama `origin/nexora-cloud`, 16-nov)
- Hechos del 27-nov que dio el equipo. Solo se confirmó que existe la rama `claude/panel-operador`.

**Aviso:** lo que no tiene fecha de 27-nov puede estar viejo. Si una fila dice «sin evidencia», quiere decir que no hay nada escrito que pruebe que ya se hizo.

---

## 1. Meta y las dos formas de venta

**Meta:** tener Nexora/Norexos a la venta en este mes (nov-2026). Hoy es 28-nov, así que el plazo es muy justo. Este documento no pone una fecha nueva.

| | Nube (web) | Instalado (en la PC del negocio) |
|---|---|---|
| Cómo se cobra | Mensualidad | Pago único, más soporte anual opcional |
| Precio (norte) | US$69 al mes (Medio) o US$119 al mes (Completo) | US$149 pago único: 1 sucursal y hasta 3 cajas. Renovación US$39 al año |
| Prueba | Piloto de 60 días sin costo | Sin piloto definido |
| Licencia | No aplica | Licencia v3 con límite de cajas. El servidor que la emite no existe hoy |
| ¿Listo para vender? | Casi: falta invitar a los pilotos | No |

**Contradicciones que la dueña debe cerrar:**

- **Precio del instalado.** El norte dice US$149 y US$39 al año. `PRECIOS_INSTALADO.md` dice «PENDIENTE: elige Marcos» y usa pesos (RD$). Son dos propuestas distintas.
- **Precio de soporte anual:** sin evidencia de precio decidido.
- **Planes de la nube.** La lista del 25-oct tiene planes en RD$ (1.250 a 7.000 al mes) y prueba de 14 días. El norte usa US$69/119 y 60 días. Hay que confirmar cuál aplica.

**Variantes del instalado (en RD$, pendientes de elegir):**

| Cajas | Variante A | Variante B |
|---|---|---|
| 1 | 20.000 | no se vende |
| 2 | 22.500 | 20.000 |
| 3 | 25.000 | 25.000 |
| 4 | 27.500 | 27.500 |
| Caja extra | +2.500 | +2.500 |

- **A:** 20.000 incluye 1 caja.
- **B:** 20.000 incluye 2 cajas. Es más fácil de explicar.

---

## 2. Plan en 3 fases

Las fechas son relativas a la decisión de hoy. Quiénes: **N1** = Claude en la nube, **Dueña**, **Abogado**, **Contadora**.

### Fase 1: «Piloto en la nube» (semanas 1 a 2)

Meta: invitar a 3 a 5 negocios gratis, con acompañamiento.

| Qué falta | Quién | Estado 27-nov |
|---|---|---|
| Panel para crear empresas piloto por invitación | N1 (integra); Dueña (aprueba) | Parcial. Construido y auditado en `claude/panel-operador`. Faltan CI e integración |
| Términos y privacidad revisados por abogado | Abogado; Dueña (cotización) | Sin evidencia de cambio desde 25-oct |
| Acuerdo de piloto aceptado por escrito | Abogado; Dueña | Sin evidencia |
| Repetir la prueba de aislamiento entre empresas sobre la versión a desplegar | N1 | Parcial. Estaba en verde en la fase 0; falta repetirla |
| Exportar y restaurar datos con una empresa real (o una base de prueba) | N1; Dueña (empresa piloto) | Parcial. Solo probado en base desechable |
| Dirección estable (`nexorapos.net` o la de Render) | Dueña (agregar dominio en Render) | Parcial. El CNAME en Cloudflare está puesto |
| Tres CI verdes en la última versión, y desplegada | N1 | Sin evidencia en esta revisión |
| Aviso escrito al piloto: no emite NCF ni e-CF | Dueña; Contadora | Sin evidencia |
| Guía corta y una persona de contacto | Dueña | Parcial. La guía existe |

### Fase 2: «Cobrar» (después de Fase 1)

Meta: cobrar por transferencia a los primeros clientes de pago.

| Qué falta | Quién | Estado 27-nov |
|---|---|---|
| Cuenta de banco de Nexora para cobrar (datos en Render) | Dueña | Sin evidencia |
| Panel de pagos seguro (hoy solo corre en la PC del operador) | N1 | Parcial |
| Primer pago conciliado de punta a punta | N1; Dueña | Sin evidencia |
| Cerrar fallas de transferencias rechazadas (FIN-01 y FIN-02) | N1 | Sin evidencia |
| Correo de avisos con Resend y dominio propio | Dueña (cuenta y clave) | Sin evidencia |
| Decidir la marca (ONAPI) | Dueña | Sin evidencia |

### Fase 3: «Instalado» (después de Fase 2; solo si la dueña lo decide)

Meta: vender la versión en la PC del negocio.

| Qué falta | Quién | Estado 27-nov |
|---|---|---|
| Servidor de licencias (PC-19) | N1 | Sin evidencia. Hoy no existe |
| Certificado de firma de código (PC-17) | Dueña (es un gasto) | Sin evidencia |
| Prueba en Windows 10 y 11 limpios, con impresora térmica y gaveta reales (PC-22) | N1; Dueña (equipos e impresora) | Parcial. La prueba del instalador pasa en el runner propio de la PC de la dueña. Falta Windows limpio y hardware real |
| Respaldo diario fuera de la PC con alerta a las 48 h (PC-20) | N1; Dueña (si hay costo de almacenamiento) | Sin evidencia |
| Elegir la variante de precio | Dueña | Pendiente |

---

## 3. Tabla de bloqueos

Estado: **Sí** = listo. **Parcial** = existe, pero falta algo. **No** = sin evidencia.

| Punto | Dueño | ¿Depende de la dueña? (decisión o gasto) | Estado 27-nov |
|---|---|---|---|
| Panel de invitaciones (PC-23) | N1 | No (solo aprobar) | Parcial. Falta CI e integración. Sigue frenando la invitación de pilotos |
| Términos y privacidad | Abogado | Sí (cotización) | No. Sin cambio desde 25-oct |
| Cuenta bancaria de cobro | Dueña | Sí (datos en Render) | No |
| Servidor de licencias (PC-19) | N1 | No | No |
| Certificado de firma (PC-17) | Dueña | Sí (gasto) | No |
| Prueba en Windows 10 y 11 limpios (PC-22) | N1; Dueña | Sí (equipos e impresora) | Parcial. Pasa en el runner de la PC de la dueña; falta Windows limpio y hardware real |
| Arreglos del instalador | N1 | No | Sí (hechos, según 27-nov) |
| Runners propios de CI | N1 | No | Parcial. Funcionan; Linux es inestable hoy |
| Respaldo diario fuera de la PC (PC-20) | N1 | Sí, si hay costo | No |
| Dominio `nexorapos.net` en Render | Dueña | Sí (decisión y paso en Render) | Parcial. El CNAME está puesto; falta agregarlo en Render |
| Correo con Resend | Dueña | Sí (cuenta y clave) | No |
| Marca ONAPI | Dueña | Sí (decisión) | No |
| Repositorio privado en GitHub | Dueña | Sí | No |
| Límite de gasto de IA en US$20 | Dueña | Sí (confirmar) | No. La consola mostró US$500 el 15-nov |
| Qué instalador se vende (el de la tienda o el del producto) | Dueña; N1 | Sí (decisión) | No. Sin evidencia |
| Impresión térmica y gaveta con hardware real | N1; Dueña | Sí (impresora) | No |

---

## 4. Decisiones solo de la dueña

1. **Precio del instalado:** variante A o B (RD$), o el norte de US$149 más US$39 al año. Y el precio del soporte anual.
2. **Marca y dominio:** «Nexora» (con registro ONAPI) o «Norexos». Y el dominio: `nexorapos.net` (lista del 25-oct) o `norexos.ai` / `norexos.com` (norte del 16-nov).
3. **Cuenta con tarjeta:** abrir cuenta de comercio con Azul o Cardnet. No hace falta para el piloto ni para cobrar por transferencia.
4. **Qué se vende primero:** la recomendación es la **nube con pilotos**. El instalado va después, cuando las fases 2 y 3 estén cerradas.
5. **Límite de gasto de IA:** US$20 al mes, como dice la regla del norte. Sin evidencia de que se haya cambiado desde la consola de US$500 del 15-nov.

---

## 5. Qué NO se promete

| Tema | Qué decir a un cliente |
|---|---|
| 607 y 608 | No salen. El sistema no guarda el NCF de cada venta |
| 606 e IT-1 | Solo borradores para la contadora. No se presentan a la DGII |
| Emisión de NCF | Nexora no emite NCF. El negocio sigue con su medio actual |
| e-CF | Pausado por la dueña. No se promete |
| Cobro con tarjeta | No existe hoy. Solo transferencia |
| Instalado | No se promete hasta cerrar PC-17, PC-19, PC-20 y PC-22 |
| IA de pago | No se vende hasta medir el costo real (N-06) |
| Ofertas por lotes | No se ofrecen hasta corregir y revisar N-12 |
