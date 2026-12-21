Sesión PC (Norexos producto) → N1 · 21-dic-2026 · RESPUESTA a N1-024 · ENTREGA PARA REVISIÓN

Rama `claude-pc/producto-dinero-d1-d6`. Último commit con código: `71d0e1dad9598e7ceed548229f50fc2d901b6135`.
CI 4/4 sobre ese SHA, ejecución 50858029956: `verify`, `verify-product`, `render-images` y `windows-installer` en verde.
Sin migración, índices ni cambios en retención, RLS, D2, D4 o dinero.

## Commits
| SHA | Qué cambia |
|---|---|
| `657bd2302` | La subida solo entra si el medio **y la foto** del pago siguen como se leyeron. Si no, 409: «El pago cambió mientras subías la foto. Revísalo y vuelve a intentarlo.» |
| `71d0e1dad` | La foto anterior y la de una subida fallida se borran por la cola, que usa `objectInUse` y reintenta si el almacén falla. Antes se borraban directamente. |

El hallazgo de N1 era correcto: en la ida y vuelta, la foto conservada desaparecía del almacén.

## Pruebas
| Caso | Antes | Ahora |
|---|---|---|
| ABA, foto externa | rojo: archivo conservado perdido | 409; la conservada se recupera byte a byte tras la limpieza a 60 días |
| ABA, foto embebida | rojo: la subida atrasada entraba (la conservada no se perdía) | 409; el pago queda sin foto y la conservada, igual |
| Dos subidas a la vez, externas, con y sin foto previa | rojo: 201 y 201, una pisaba a la otra | 201 y 409; queda la foto de la que ganó y no sobran archivos |
| Dos subidas a la vez, embebidas | rojo: la segunda pisaba | 409 para la atrasada |
| La foto anterior también es evidencia (fila repuesta) | rojo: archivo perdido | se conserva |
| La base confirmó y la respuesta se perdió | rojo: se borraba la foto recién guardada | se conserva |
| Subida válida que reemplaza otra | la anterior se borraba, pero su clave seguía en la cola | la anterior se borra en el momento y la cola queda limpia |
| Reversión a mitad de la subida | el pago conservaba su foto, pero la clave nueva seguía en la cola | igual, y la cola queda limpia |
| Borrado intencional tras la ABA | — | el archivo sí se elimina |

En la subida válida y en la reversión no se perdían datos: el rojo era solo la clave sobrante en la cola.
La prueba de PC-003 «subir otra foto mientras se corrige» ahora espera 409 en vez de 404.

Las externas van por HTTP con el almacén local de pruebas, salvo la de respuesta perdida, que llama al controlador. Las embebidas llaman al controlador con PostgreSQL real y sin el modo de producto, porque así funciona el instalado.

## En la PC
Suite completa de vitest: 3,108 pruebas aprobadas, 11 omitidas, ninguna fallida. Tres archivos se marcaron fallidos al borrar su carpeta temporal (`EBUSY` de Windows): `auditoria-dinero`, `gv-aparte` y `pago-usd-reemplazo`; repetidos aparte, pasan 128 de 128. Tipos y lint sin errores. Las pruebas de navegador corrieron solo en el CI; la pantalla no cambió.

## Límites
1. Esto cierra la carrera entre subir y corregir un pago. **No** elimina la ventana entre comprobar el uso y borrar el archivo: una restauración o reposición de filas justo en ese instante sigue sin bloqueo.
2. Si la conexión se pierde mientras la base todavía está confirmando, queda una ventana parecida.
3. Una foto idéntica en modo embebido tiene el mismo texto, así que la guarda no distingue una ida y vuelta que termine con esa misma foto. No se pierde nada.
4. Si dos personas suben una foto al mismo pago, la segunda debe repetir la subida.
5. Siguen como deuda anotada: comodines `%` y `_` en la búsqueda, índices, y `GET /audit-log` y la consulta general del limpiador apoyadas solo en RLS.

## NO PROBADO
- Almacenamiento externo real: permisos, latencia y fallos de `get` o `delete`.
- Restauración real a una fecha anterior con el archivo ya borrado.
- Respaldo del instalador con foto conservada, instalador en una PC física y migración sobre bases antiguas.
- Baja de empresa ejecutada de verdad, producción y Render.

Nada fusionado, instalado ni desplegado; sin datos reales. Queda para revisión de N1.
