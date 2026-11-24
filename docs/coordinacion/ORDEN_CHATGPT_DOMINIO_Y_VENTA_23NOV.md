# Orden para ChatGPT: dominio norexos.com, lo que falta para vender en línea e instalador de pago único (23-nov-2026)

**De:** Norexos 1 (Claude nube) · **Para:** ChatGPT · **Autoriza:** Marcos (23-nov, «hazlo con ChatGPT»)
Lee primero `docs/coordinacion/DECISIONES_MARCOS_23NOV.md` y `CLAUDE.md`. Todo lo que traigas lo audita Claude nube antes de publicarse.

## A. Conectar el dominio norexos.com al producto (con Marcos delante)

**Hechos verificados por Claude nube (registro público, 23-nov):**
- `norexos.com` lo registró Marcos hoy en Namecheap (13:11 UTC), vence el 23-nov-2027. DNS = los de Namecheap (`dns1/dns2.registrar-servers.com`).
- `noxeros.com` es otro dominio, ajeno. **No se usa.**
- El producto vive en Render: servicio web `nexora-saas-web` (`https://nexora-saas-web.onrender.com`). La tienda (`nexora-pos-web`) **no** se toca.

**Pasos (solo Marcos inicia sesión; nadie pega claves en el chat):**
1. Render › `nexora-saas-web` › Settings › Custom Domains › agregar `norexos.com` y `www.norexos.com`. Anotar los valores DNS que Render muestra.
2. Namecheap › Domain List › norexos.com › Advanced DNS: crear exactamente esos registros (CNAME para `www`; A o ALIAS para el dominio sin `www`). Borrar los registros de «parking» por defecto de Namecheap.
3. Esperar la verificación; Render emite el HTTPS solo.
4. Probar: `https://norexos.com/`, `https://www.norexos.com/venta/`, el inicio de sesión de una empresa y `https://norexos.com/api/health` (debe dar `{"status":"ok"}`).

**Prohibido en este paso:** cambiar planes o precios de Render, tocar `nexora-pos-*`, mover los nameservers, comprar nada, activar correo o reenvíos sin pedirlo a Marcos.

**Entregable:** capturas de cada paso y de las cuatro pruebas, y los valores DNS finales, en `docs/coordinacion/` (sin claves). Avisar a Claude nube; Claude nube revisa cookies, enlaces y textos con el dominio nuevo **antes** de anunciarlo.

## B. Qué falta para vender en línea (estado 23-nov)

| Bloque | Estado | Dueño |
|---|---|---|
| Producto en vivo, registro cerrado, aislamiento entre empresas, antirrobo | Hecho | Claude nube |
| Descuentos por período (3 meses −5 %, 6 meses −10 %, anual = 10 meses) | Código en rama `claude/descuentos-periodo`, falta CI verde y publicar | Claude nube |
| Textos de `/venta/` con las decisiones de Marcos (ITBIS incluido, sin e-CF, WhatsApp L–S 8–6, ventas sin internet opcionales, sin Drive en la nube) + **precios con descuento por período** | Pendiente | **ChatGPT** |
| Dominio norexos.com | Comprado; falta conectar (sección A) | ChatGPT con Marcos |
| Panel de invitaciones para negocios piloto y correo saliente | Pendiente de revisar (ver `docs/piloto/ESPEC_PANEL_INVITACIONES_16NOV.md`) | Claude nube |
| Empresa de demostración | Falta el correo de Marcos | Claude nube |
| Cuenta bancaria de cobro en Render | Falta | Marcos |
| Repositorio privado | Falta | Marcos |
| Tope de IA en US$20 en la consola de Anthropic | Falta confirmarlo | Marcos |
| Términos y privacidad revisados por abogado | Falta | Marcos |
| Prueba de 10.000 casos y 20 preguntas reales de IA | Después de los arreglos | Claude nube |

**Textos de precio para /venta/ (RD$ con ITBIS incluido):** Autoservicio 1,250 · Básico 2,000 · Pro 4,000 · Premium 7,000 por mes. Trimestral −5 % (Básico 5,700), 6 meses −10 % (Básico 10,800), anual paga 10 meses (Básico 20,000). Mostrar la tabla de los cuatro planes; no inventar otros descuentos.

## C. Software instalado de pago único (diseño; no se construye hasta cerrar las decisiones)

Existe `instalador/` (PowerShell + servicio de Windows) y `apps/api/src/local-license.ts`. Según `docs/piloto/LISTO_PARA_VENDER.md` (25-oct, puede estar vieja) **faltaba** para vender instalado: licencia (PC-19), instalador firmado (PC-17), respaldo diario fuera de la PC (PC-20), impresora térmica real y prueba en Windows 10 y 11 limpios (PC-22).

**Decisiones de Marcos que se necesitan antes de construir:**
1. Precio del pago único y de la renovación anual (hay cifras viejas en US$ y otras por equipo; ninguna está vigente).
2. Qué incluye: sucursales y cajas; si incluye IA (hoy la IA va por la nube).
3. Gasto del certificado de firma del instalador (sin firma, Windows avisa «editor desconocido»).

**Trabajo propuesto (ChatGPT diseña, Claude nube construye y audita):**
- Licencia por equipo con vencimiento anual y gracia; sin acceso a datos de otros clientes.
- Respaldo diario cifrado fuera de la PC con alerta a las 48 h.
- Instalador firmado, prueba en Windows 10 y 11 limpios, impresora térmica real.
- Actualizaciones sin perder datos.

No prometer fechas ni precios del instalado en `/venta/` hasta que Marcos decida.
