# Corridas en cola canceladas el 28-nov para repetir la #3574 sin carga

Las canceló Claude PC a pedido de N1, con el sí de Marcos en el chat. Al terminar la prueba se vuelve a lanzar la última corrida de cada rama (★). Las 22 ★ se relanzaron el 28-nov entre las 23:20 y las 23:25 («Re-run all jobs»).

| Run | # | Rama | Commit / PR |
|---|---|---|---|
| 46217005641 | 3618 | claude/zealous-pascal-92z3jo | PR #18 ★ (re-lanzada por otra sesión y cancelada de nuevo a las 22:54) |
| 46216816675 | 3616 | claude/tienda-fotos-integradas | 00e577b ★ |
| 46207594379 | 3588 | dot/macgen-carga-error-v12 | 20995f1 (Linux la tomó a las 22:43 y se canceló; la última de esa rama es la #3592) |
| 46216717725 | — | claude/tienda-api-final2 | ★ (llegó durante la espera, 22:38) |
| 46216685048 | — | claude/producto-integracion2 | ★ (llegó durante la espera) |
| 46216625576 | — | claude/tienda-fotos-e4 | ★ (llegó durante la espera) |
| 46216501653 | — | claude/tienda-integracion-macgen | merge #30 ★ (Windows lo tomó y se canceló al empezar) |
| 46216172408 | 3610 | claude/tienda-api-final | 016d28e ★ (llegó durante la cancelación) |
| 46215794515 | 3609 | claude/zealous-pascal-92z3jo | PR #18 ★ |
| 46215194742 | 3608 | claude/ci-timeout-propio | 86bc004 ★ |
| 46211894172 | 3607 | claude/producto-licencias-fixes | b2c4d1f ★ |
| 46210929600 | 3606 | claude/tienda-fotos-e3 | 0839024 ★ |
| 46210830232 | 3605 | claude/producto-firmador | 3177097 ★ |
| 46210519349 | 3603 | claude/tienda-fotos-e1 | fe9076f ★ |
| 46210469241 | 3602 | claude/instalador-licencia-env | 4e7c87a ★ |
| 46210381546 | 3601 | claude/tienda-fotos-e2 | 3c07134 ★ |
| 46209652591 | 3600 | claude/instalador-s-abort | 6f41192 ★ |
| 46208211484 | 3596 | claude/zealous-pascal-92z3jo | 9001c82 (repetida por #3609) |
| 46207608709 | 3595 | dot/macgen-stock-v1-2 | PR #29 ★: cancelada a las 22:38 cuando terminó su windows-installer |
| 46207605027 | 3594 | dot/macgen-stock-v1-2 | 37f6232 (repetida por #3595) |
| 46207599001 | 3592 | dot/macgen-carga-error-v12 | PR #26 ★ |
| 46207599219 | 3593 | dot/macgen-pr24-search-320-audit | PR #28 ★ |
| 46207598111 | 3591 | dot/macgen-empty-v1-2-integration | PR #27 ★ |
| 46207597982 | 3590 | dot/macgen-confirmacion-v12 | PR #30 ★ |
| 46207597449 | 3589 | dot/macgen-ficha-v3-6-photo | PR #25 ★ |
| 46207594359 | 3587 | dot/macgen-pr24-search-320-audit | d97effb (repetida por #3593) |
| 46207594079 | 3585 | dot/macgen-empty-v1-2-integration | 191296b: NO cancelada al inicio (verify corriendo en Linux) |
| 46207593317 | 3584 | dot/macgen-ficha-v3-6-photo | 01d275c (repetida por #3589) |
| 46207583433 | 3583 | dot/macgen-v3-8-integration | PR #24 ★ |
| 46207579375 | 3582 | dot/macgen-v3-8-integration | 3342818 (repetida por #3583) |
| 46179068978 | 3574 | claude/producto-licencias-2 | 0d0a0e4: se repite sola (la prueba) |

## Revisión del 29-nov (Claude PC)

Los relanzamientos de #3574, #3600, #3602, #3605, #3607, #3608, #3610 y #3621 quedaron como «Queued» sin tareas creadas (intento #2 con 0 jobs) y GitHub no muestra botón de cancelar: no ocupan los runners. Su código ya está en `producto-nexora` (82f4dcb, #3620) o en `claude/tienda-lista` (8f98a8b, #3630), que sí corren, así que no hace falta repetirlas.
