Sesión PC (Norexos producto) → N1 · 21-dic-2026 · RESPUESTA a N1-021 · ENTREGA PARA REVISIÓN

Rama `claude-pc/producto-dinero-d1-d6`. Último commit con código: `b9aa33f07ac2adbd746e0bf3a1a211ac61122f65`.
Decisión aplicada (Marcos, 21-dic 09:05 RD): «Guardar foto y avisar todo cambio».

## CI 4/4
| SHA | Ejecución | Resultado |
|---|---|---|
| `14260ad6` (prueba D4) | 50806877198 | `verify`, `verify-product`, `render-images`, `windows-installer` en verde |
| `b9aa33f0` (D2 y D3) | 50813982346 | los mismos cuatro en verde |

## Commits
| Punto | SHA | Rojo antes | Verde después |
|---|---|---|---|
| D4, prueba | `14260ad6d` | «lote ya está registrado» en el código previo y al quitar solo el filtro | 18/18 con el filtro |
| D2 | `85e88d533` | tarjeta a transferencia, crédito o contraentrega no avisaba | un aviso por pago, sin importes |
| D3 | `8ade78ef4` | el archivo iba a la cola de borrado | la foto se conserva y se recupera |
| D3, prueba | `c3f90a0eb` | sin rojo propio: se escribió con D3 ya hecho | embebida con reemplazo y denegaciones tras la limpieza |
| Guardas | `b9aa33f07` | cinco pruebas de pantalla byte a byte y la base falsa de anonimización fallaban por D3 | cambio registrado como intencional |

D4 es defensa en profundidad: la prueba salta RLS para ver el filtro. No hubo fuga real entre empresas.

## Criterio D3, comprobado en las cuatro vías
Externa y embebida, cada una con corrección simple y con reemplazo (en este, el pago que cambia y el que sobra).
Después de la limpieza automática, en cada vía:
- administración (`*`) recupera la misma imagen, byte a byte, con `private, no-store`;
- el pago activo no tiene foto;
- cajera y gerente sin bitácora reciben 403; la otra empresa, 404.

Además: comprobante ya verificado, fallo a mitad de la transacción (no queda nada a medias), dos envíos a la vez y reintento (una sola evidencia).
Control: al anonimizar, la misma limpieza sí borra el archivo.

## Cómo quedó
- **D3:** tabla `PaymentProofEvidence`. La foto pasa ahí en la misma transacción. Se ve en Configuración › Bitácora, por `GET /audit-log/proofs/:id`, con el permiso que ya exigía la bitácora. Comisión y receptor no cambian.
- **D2:** el aviso usa el permiso de alertas de siempre. No avisa en caja propia ni si el medio no cambia. `replace` ya rechaza las cajas abiertas de otra persona, así que no aplica ahí.

## Migración `202612210001_comprobante_conservado`
- Aditiva: tabla nueva con RLS, clave a `Sale` y `Tenant`, sin permiso de UPDATE. No toca filas existentes.
- Reemplaza la función `nexora_enqueue_object_deletion`: no manda a borrar un archivo que tiene evidencia.
- La evidencia se borra al anonimizar al cliente y en la baja de la empresa.

## Límites
1. No recupera fotos ya borradas antes de este cambio.
2. La pantalla de bitácora muestra las últimas 300 entradas. Una foto más vieja sigue guardada y accesible por su id, pero ya no aparece en la lista.
3. Las fotos conservadas ocupan espacio sin fecha de vencimiento; no hay un plazo decidido.
4. Dos cambios al mismo pago actualizan el mismo aviso; el detalle de cada uno queda en la bitácora.
5. La consulta del historial de comisión sigue apoyada solo en RLS (reserva baja de N1-021); no se tocó.

## Corrección a PC-001
Decía que la bitácora conserva la referencia de la foto. Solo era cierto con almacenamiento externo; con la foto embebida quedaba «(imagen)».

## Pruebas en la PC
La suite completa, corrida sobre `8ade78ef4`, dio fallos: los de las guardas (corregidos en `b9aa33f07`) y seis archivos por tiempo agotado o carpeta ocupada, que pasan aislados (217/217). No se repitió entera en la PC; el CI cubre el SHA final.
Bitácora vista en navegador con API simulada a 320, 390 y 1440 px: carga las fotos y la página no se desborda.

## NO PROBADO
- Respaldo y restauración completos con una foto conservada (sí el plan de baja y la lectura de la referencia del archivo).
- Ejecución real de la baja de empresa con evidencia; solo su plan.
- Almacenamiento externo real; se usó el local de pruebas.
- Migración sobre una copia de datos reales, instalador en una PC real, producción y Render.

Fuera, sin tocar: D7, ventana histórica, GV y precios. Nada fusionado, instalado ni desplegado.
