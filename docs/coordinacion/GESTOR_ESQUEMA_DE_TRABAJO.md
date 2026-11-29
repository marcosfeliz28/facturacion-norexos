# Esquema de trabajo del gestor (Norexos 1) · actualizado 29-nov-2026

Dos áreas: **S = Software para vender** · **T = Tienda virtual**. También **I = CI/PC**, **O = Operación** (de N2) y **G = Gestión**. Se revisa cada 30 min con el skill `gestor-activo`. Nivel de agente: **H** investigador (Haiku) · **S** constructor (Sonnet) · **V** verificador independiente · **Yo** = Opus, solo decido/junto/verifico.

## Software para vender (S)
| ID | Qué | Estado | Siguiente paso | Quién | Espera a |
|---|---|---|---|---|---|
| S1 | Integración de producto en `producto-nexora` | d531c2a9, CI verde en el SHA exacto | mantener | Yo | — |
| S2 | Licencias pasos 2–4 (emisor, prueba 7 días, panel) `claude/producto-licencias-2` 0d0a0e4f | subido; CI en cola (#3574) | revisar CI → V sobre dinero/seguridad → avanzar `producto-nexora` | V + Yo | CI de la PC |
| S3 | Firmador de licencias `claude/producto-firmador` 31770974 | código subido; 37 pruebas; sin probar Postgres/Docker/Render | V independiente; CI; crear servicio privado en Render (≈US$7/mes, tope provisional US$15/mes) | V, Yo | CI; confirmar plan en Render |
| S4 | Instalador entrega URL/token/empresa `claude/instalador-licencia-env` 4e7c87a0 | subido; sin ejecutar PowerShell/NSIS | integrar con S5 (choque en FitStore.nsi y validar.mjs) | S + V | Claude PC (VM) |
| S5 | Instalador PATH + `/S` temprano: `claude/instalador-node-path` eb4429d5 y `claude/instalador-s-abort` 6f411922 | subidos; PATH ya probado en VM por Claude PC (con Node en PATH) | integrar S4+S5 en una rama; CI; repetir VM | S, Claude PC | CI + VM |
| S6 | Primera huella de producción en `license-trusted-keys.json` | pendiente | tras crear el firmador: leer `/public-key`, registrar huella `active` | Yo | S3 desplegado |
| S7 | URL real del servidor central de licencias | marcador `CENTRAL_PENDIENTE.invalid` | decidir dominio/URL del servicio de plataforma | Marcos/Yo | Marcos |
| S8 | Certificado de firma del .exe | sin comprar (≈US$200–600/año, a confirmar) | pedir cotización exacta y presentarla | Yo | Marcos (gasto) |
| S9 | Nube con pilotos (ruta sin certificado) | panel de invitación, cobro, términos, página de precios | ver «Lo que puede faltar» | S | varios |
| S10 | Despliegue | nada listo | 3 CI en el SHA exacto + 0 cajas + aceptación de Marcos | Yo | Marcos |

## Tienda virtual (T)
| ID | Qué | Estado | Siguiente paso | Quién | Espera a |
|---|---|---|---|---|---|
| T1 | PR #24–#30 de Dot | locales OK; CI oficial en cola | integrar #24→#28→#26→#25→#29→#27→#30 | Yo (+S si hay conflictos grandes) | CI |
| T2 | Rendimiento (móvil 61–71, CLS 0,949) | orden en C-010 | Dot lo entrega tras T1; Lighthouse por Claude PC | Dot | T1 |
| T3 | Fotos reales de internet: E1 fe9076f3 (8), E2 3c07134a (5, 4 pisan fotos de N2), E3 0839024f (3), +19 dudosas | subidas | revisar dudosas; quitar de E2 las que pisan a N2; **segunda vuelta** de marcas no buscadas a fondo; integrar sobre la base | H/S + V | T1 |
| T4 | 209 sin foto (genéricos sin marca, Alikka…) | internet no alcanza | N2 fotografía; decidir si se publican sin foto | N2 | Marcos/N2 |
| T5 | Números de WhatsApp (3 áreas) | faltan | ponerlos en la config | Yo | Marcos |
| T6 | Quitar bloqueo de Google | interruptor listo en `claude/tienda-seo` (VITE_INDEXABLE=1 + VITE_SITE_URL) | solo con T2 ≥ 90, T5, fotos y aprobación de capturas | Yo | Marcos |
| T7 | Catálogo «al día» | `catalog.json` es una copia estática | **resolver** (ver «Lo que puede faltar») | S | decisión técnica |
| T8 | Aprobaciones visuales de Marcos (Ficha, Catálogo V3.6, Caja V1, #41–#45) | Dot las lista | Dot entrega tabla única (C-010) | Dot | Marcos |

## CI / PC (I)
| ID | Qué | Estado | Siguiente paso |
|---|---|---|---|
| I1 | Cola de la PC (un trabajo por runner) | ≈14 runs de Dot en cola | pedir a Dot ≤ 2 ramas/día; GitHub hospedado vuelve hacia el 30-nov |
| I2 | Timeouts de `verify` bajo carga | 4 tests (api.test.ts:7042, :9038; calidad-dinero-api.test.ts:606, :683) | solo si se repiten con la PC libre, subir límites en el runner propio |
| I3 | 4 pruebas `instalador/tests/*.test.mjs` que fallan (3i, 3j, Get-Acl, exitcode) | sin diagnosticar | H: comprobar si fallan en la base y si el CI las corre |
| I4 | Vigilante WSL, `.wslconfig` | hecho por Claude PC | — |

## Operación (O, lo lleva N2; yo solo cierre diario)
| ID | Qué | Estado |
|---|---|---|
| O1 | Revisión diaria y cierre PDF | corre sola (trigger); 28-nov enviado |
| O2 | Transferencias con referencia «1111/111» sin verificar | pregunta a Marcos |
| O3 | Descuentos > 15 % (FS-0000811/828/836/837) | decisión de Marcos |

## Gestión (G)
| ID | Qué |
|---|---|
| G1 | Recuento a Marcos cada 2 h; revisión interna cada 30 min (skill `gestor-activo`) |
| G2 | Canal con ChatGPT/Dot: `tienda-online/CANAL_DOT_CLAUDE.md` (C-010 abierto) |
| G3 | Limpieza de worktrees y disco tras cada cosecha |
| G4 | Decisiones de licencias aplicadas por defecto (cambio de PC = revocar y emitir nueva; revocación definitiva; sin tope en prueba; mejora solo por plan; aviso día 5 en Ajustes) — Marcos puede cambiarlas |

## Lo que puede faltar (análisis del gestor; revisar y completar)
**Software**
1. **Actualización de clientes instalados** (cómo reciben versiones; hoy el instalador actualiza, falta el canal y la verificación de firma).
2. **Respaldo fuera de la PC (PC-20)** y respaldo de las tablas de plataforma/licencias.
3. **Cumplimiento fiscal DGII** (NCF/e-CF): confirmar con contador/abogado qué exige la versión que se vende.
4. **Contrato/EULA y política de privacidad** revisados por abogado; términos de la prueba de 7 días.
5. **Cobro**: cómo se cobra la mensualidad y la renovación (procesador local, transferencias), y registro de pago confirmado → emisión.
6. **Soporte**: canal, tiempos, plantilla de reportes y registro de incidencias; manual de usuario y guía de instalación.
7. **Observabilidad**: alertas de Render, página de estado, registro de errores del firmador y de `/license/renew`.
8. **Impresora térmica real** y prueba en Windows 10 y 11 con instalación limpia y actualización.
9. **Migración de datos** desde un Nexora anterior (la dueña ya tuvo uno).
10. **Prueba de carga y revisión de seguridad** antes de abrir el registro público.
**Tienda**
11. **Catálogo al día** (T7): reconstrucción programada del sitio estático desde el POS, o endpoint público; y qué hacer con productos agotados.
12. **Páginas legales y de contacto**: privacidad, devoluciones/cambios, horario, mapa de la tienda física.
13. **Compartir bien**: metadatos para WhatsApp/Instagram (Open Graph), favicon, sitemap solo al abrir.
14. **Medición**: analítica respetuosa de privacidad y seguimiento de cotizaciones enviadas por WhatsApp.
15. **Flujo de punta a punta**: probar cotización → WhatsApp real con los números definitivos, en móvil real.
16. **Dominio y correo** (no bloquean el lanzamiento; sí conviene decidir antes de abrir a Google para no perder posicionamiento).
