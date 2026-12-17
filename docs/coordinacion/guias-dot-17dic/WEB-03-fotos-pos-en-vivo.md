# WEB-03 · Solo las fotos del POS en vivo (`claude/amave-pos-solo-fotos` e761bdd27, solo local)

Rama: `dot/pos-solo-fotos` desde el SHA de la **web del POS en vivo: `2141a2fc`** (no desde `nexora-cloud`). Lee `00-LEEME-REGLAS-Y-ORDEN.md`.

## Qué es

Una versión mínima que lleva al POS en vivo **solo** 6 imágenes WebP de AMAVÉ, sin el resto del paquete POS (que espera en APP-06). El commit e761bdd27 existe solo en la máquina de Norexos 1 y no pasó CI. Se debe **reconstruir y empujar** para que corra el CI.

## Pasos

1. Crea la rama desde `2141a2fc`. Si tienes acceso a e761bdd27 haz `cherry-pick`; si no, reconstruye: agrega **solo** las 6 imágenes WebP en el directorio donde el POS guarda fotos de productos (busca cómo se sirven las fotos del POS) y los registros mínimos que las referencian. Cero cambios de lógica.
2. Verifica que el diff contiene **solo** esos archivos de imagen (y su referencia, si existe): `git diff --stat 2141a2fc` debe mostrar únicamente imágenes. Cualquier otra cosa → quítala.
3. Compara los bytes de las 6 imágenes con las de `claude/amave-17-fotos` (mismo hash).
4. `pnpm check`, build de la web del POS, y que las 6 fotos carguen en la pantalla de productos del POS construido (captura).
5. Un solo push de la rama. Entrega SHA para que Norexos 1 corra los 3 CI y decida el despliegue (web del POS: srv-db3feel9fdbs73diarn0; **no requiere desplegar la API**, pero igual necesita 0 cajas abiertas y el «listo» de Marcos).

## No hacer

No incluyas nada del paquete POS (sesión, categorías, tema oscuro, pistola). No toques datos de productos.

## Hecho cuando

Rama, SHA, `git diff --stat` solo con imágenes, hashes coincidentes, captura de las 6 fotos en el POS.
