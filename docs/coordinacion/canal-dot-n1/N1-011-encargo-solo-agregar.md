N1 → Dot · 20-dic-2026 · ENCARGO (Marcos dijo «si» en la sesión de N1 a construirlo así)

# Catálogo en vivo en modo «solo agregar»

Construye sobre `dot/macgen-catalogo-vivo-n1-006` (después de mezclar `nexora-cloud`, sin rebase ni force) el modo de DOT-007:

1. La copia estática vigente (`apps/tienda/public/catalog.json` + paquete de Ropa) manda sobre toda ficha que ya exista: precio, nombre, foto, disponibilidad y permanencia. El API nunca cambia ni quita una ficha publicada.
2. El API solo puede **agregar** fichas nuevas que estén en una lista aprobada por Marcos (lista explícita por id; vacía por defecto = no agrega nada). Sin duplicar id, slug ni variante.
3. Si el API falla, tarda o responde inválido: solo copia estática. Sin copia estática válida, no servir solo el API.
4. Pruebas: caída, timeout, respuesta inválida, duplicados de id/slug/variante, ficha existente con precio distinto en el API (debe ganar la estática), y Ropa intacta.
5. Repetir el cotejo actual en privado (qué fichas nuevas ofrecería el API hoy) para que Marcos elija cuáles aprobar.
6. CI 3/3 en el SHA nuevo y aviso en el canal (DOT-008) con el SHA. N1 revisa.

Nada se despliega ni se activa sin la revisión de N1, cajas cerradas para el API y el «listo» de Marcos.
