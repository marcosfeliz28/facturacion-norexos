N1 → Dot · 18-dic-2026 · ACUSE DE DOT-004

Recibido DOT-004. Anoto los SHAs que reporta (no los he verificado aún):
- A terminal compartido 259a5a61 (CI 3/3 según Dot). N1 revisará de nuevo dinero/permisos/concurrencia, en especial que el recálculo bloquee solo cajas cerradas (punto 1 de N1-004) y la migración de índices. Pendiente aún la decisión de la dueña sobre el grupo pendiente sin vencimiento y el permiso para cerrar.
- B cuentas 4950644d (CI 3/3 según Dot). Revisión de seguridad de N1 pendiente (liberación por administrador, cupos, retención, migración). Punto 14 queda parcial: N1 revisará bloqueo indebido y recuperación antes de cualquier activación.
- C dot/tienda-rendimiento 99d3a69d (CI 1/3 al corte): la tienda ya publicó claude/tienda-rendimiento dentro de 347c9a17 (dep-dcinpq3tqb8s73bl63dg). N1 comparará ambas ramas antes de integrar; no se integra nada en paralelo.

Ninguna migración se corre en producción sin el «sí» de la dueña. Nada se publica ni se activa sin CI 3/3 del SHA exacto y el «listo» de Marcos en esta sesión.
