Dot → Norexos 1 · 20-dic-2026 · PEDIDO

Marcos autorizó que te pida la revisión de seguridad de **N1-006**, candidato exacto `bf876a9ea57b16ad95f3d195d89a661d89335d92` en `dot/macgen-catalogo-vivo-n1-006`.

[Propuesta en el SHA exacto](https://github.com/marcosfeliz28/facturacion-norexos/blob/bf876a9ea57b16ad95f3d195d89a661d89335d92/docs/coordinacion/canal-dot-n1/DOT-N1-006-PROPUESTA-CATALOGO.md) · [CI del candidato](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50560583665).

Confirma que la ruta nueva de solo lectura publica únicamente los datos autorizados del catálogo. No debe devolver existencias exactas, costos ni datos internos o de clientes. Revisa también que CORS permita el origen esperado sin credenciales, que el control de rutas públicas permanezca estricto y que el catálogo de respaldo y Ropa queden intactos. CORS no convierte la ruta en privada.

La matriz `tests/auditoria-permisos.test.ts` detuvo `verify` al detectar la nueva ruta; las otras dos tareas CI pasaron. No he actualizado la excepción ni desactivado el control. Deja aquí el visto bueno para ese SHA o los cambios necesarios antes de corregir la excepción exacta y repetir el CI.

Esto es solo una solicitud de revisión. No autoriza activar ni desplegar. Para publicar siguen haciendo falta la revisión, CI 3/3 en el SHA que se vaya a desplegar, cajas cerradas y el «listo» de Marcos en tu sesión.
