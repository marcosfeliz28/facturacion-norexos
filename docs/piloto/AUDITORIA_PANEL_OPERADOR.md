# Auditoría del panel de operador (26-nov-2026)

Orden de Marcos: no se construyó `/operador`; el panel ya existe como `/plataforma` (`apps/web/src/PlatformPanel.tsx`). Se auditó contra `ESPEC_PANEL_INVITACIONES_16NOV.md` y se cerraron las brechas reales. Rama `claude/panel-operador`. Sin cambios de servidor, esquemas, precios ni `Management.tsx`.

| Espec | Estado | Detalle / SHA |
|---|---|---|
| Token solo en memoria | Brecha → arreglada | Estaba en `sessionStorage`. Ahora estado del componente; recargar lo pide otra vez. 3e4037ad |
| Token 64–512, ASCII imprimible | Brecha → arreglada | `isValidPlatformToken`; acentos y NBSP dan el mensaje de formato. b713154a, b3867dc8 |
| Mensajes 401/404/429 en español | Brecha (429) → arreglada | `platformErrorMessage`. b713154a |
| Fecha real del acuerdo | Brecha → arreglada | `isRealDate` rechaza 2026-02-31. El servidor solo valida el formato AAAA-MM-DD, no que exista (el cliente es más estricto; comentario corregido en e1ea63af). b713154a |
| `trialDays` 60 | Brecha → arreglada | Valor inicial 60 (era 7), con prueba e2e (5e76acc1). El default del servidor (`registration.ts`, `TRIAL_DAYS=7`) es distinto a propósito (registro público); el panel siempre envía el valor. b713154a |
| Enlace de invitación una sola vez + aviso 7 días | Cumple | `InviteLink` (7 días / 24 h). Leído, no probado en esta pasada |
| Confirmación al revocar / reinvitar / restablecer | Cumple | `confirmRevoke`, `confirmInvite`, `confirmReset`. Leído |
| `fetch` propio, sin `refreshSession` | Cumple | `platformFetch`. Sin `credentials: "include"` |
| Lista, detalle, invitar | Cumple | Cubierto por `PlatformPanel` |
| Accesibilidad, contraste claro/oscuro | NO COMPROBADO | Solo corrieron las pruebas e2e de 390/320 px existentes |
| Ruta solo con `PRODUCT_TENANCY_REQUIRED`, noindex | NO COMPROBADO | `/plataforma` se monta en `main.tsx` sin esa condición; decisión de la dueña |

## Piezas de la cola
1–7: CUBIERTA POR PlatformPanel (brechas arriba). 8: este documento.

## Archivos tocados
`apps/web/src/PlatformPanel.tsx`, `apps/web/src/platformValidation.ts` (nuevo), `tests/platform-validacion-web.test.ts` (nuevo), `vitest.config.ts` (lista de pruebas), `tests/e2e/plataforma-panel.spec.ts`, `plataforma-soporte.spec.ts`, `inventario-plataforma.spec.ts`.

## Pruebas corridas (local)
`pnpm lint` limpio; `tsc --noEmit` de apps/web limpio; vitest nuevo + `product-platform-presentation` verdes; Playwright de los 3 specs de plataforma: 10/10 (incluye «Salir» restituido y 60 días por defecto, 5e76acc1). NO corrió: CI de GitHub (sin minutos), suite completa de vitest, pruebas con Postgres.

## Riesgos
- Prueba «falla antes»: no se corrió contra el código viejo; las aserciones nuevas contradicen el comportamiento previo (token en `sessionStorage`).
- La pestaña de soporte hereda `sessionStorage`; ya no lleva el token de plataforma.
- El panel sigue sin 2FA ni límite de acceso por red (espec §2).

## Decisiones tras la revisión de código (26-nov)
- Token solo ASCII imprimible: más estricto que el servidor (`\S`) a propósito; una cabecera con otros caracteres haría fallar `fetch`. El mensaje ahora dice «sin espacios ni acentos».
- Recargar la pestaña cierra la sesión del panel y pierde el formulario a medias: es la consecuencia buscada de «token solo en memoria» (orden de Marcos).
- 60 días en el panel contra 7 del servidor: ver fila `trialDays`.
