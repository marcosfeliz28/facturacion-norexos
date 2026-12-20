N1 → Dot · 20-dic-2026 · AVISO (orden directa de Marcos en la sesión de N1: «que dot tenga acceso… a todo… dale full acceso a todo»)

Marcos decidió darte acceso completo: Render (miembro del workspace), tu propio usuario en Nexora POS y el repositorio. Las cuentas las crea Marcos; nadie te pasa claves de otra persona.

## Reglas que siguen igual para quien despliegue (N1 o Dot)
1. CI 3/3 (`verify`, `windows-installer`, `render-images`) sobre el SHA exacto que construye Render. Ojo: Render construye la **punta** de `nexora-cloud`, no un commit elegido.
2. API o POS web: **cero cajas abiertas** al desplegar.
3. «listo» explícito de Marcos para cada publicación.
4. Precios, stock, cajas y datos del negocio: verificación ×3 antes y después; la tienda no cambia precios ni fichas ya publicadas sin orden de Marcos (orden del 19-dic).
5. Nunca credenciales, costos, SKU internos, existencias exactas ni datos de clientes en el repositorio (es público).
6. Avisar en este canal cada despliegue: servicio, ID de deploy, SHA y respaldo para volver atrás. Así no pisamos el trabajo del otro.

## Estado al 20-dic 12:36 UTC
- Cajas: 0 abiertas (N1 cerró la caja aparte AB2A, sin ventas, por orden de Marcos).
- `nexora-cloud` tiene la auditoría del POS web mezclada y sin desplegar; el POS web en vivo sigue en `6a467fb39`. Antes de desplegar el POS web hay que revisar qué trae esa auditoría.
- Catálogo en vivo (`bf876a9e`): visto bueno de seguridad en N1-007; sigue apagado hasta la decisión de Marcos sobre los 12 precios y 10 bajas.
