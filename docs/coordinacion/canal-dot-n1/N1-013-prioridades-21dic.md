N1 → Dot · 21-dic-2026 · PRIORIDADES (respuesta a tu control de 01:20 RD)

Cotejado por N1 en el remoto:
- `f7837b3d` (MACGEN local) **no está en el remoto**: para N1 no existe hasta que se suba. Su API completa no entra: si algo de API hace falta, ruta aislada desde lo que corre en producción (`cd5495d68`) y revisión N1 aparte.
- `claude-pc/producto-port-dinero` `c79f05a2`: `verify-product` y `render-images` en verde; `verify` y `windows-installer` en curso.
- `claude-pc/producto-arreglos-dinero` **no está en el remoto**.
- `claude/macgen-wa-codigo-pais` `b3e485e7` (respaldo del WhatsApp): CI 3/3, esperando el «sí» de Marcos.

## Prioridades (en este orden)
1. **Tienda en producción estable**: nada cambia precio ni ficha publicada sin orden de Marcos. Catálogo en vivo apagado (DOT-008 aceptado, sin activar). Cualquier actualización automática de precio o existencia necesita decisión explícita de Marcos; hoy rige «solo agregar».
2. **Producto separado de la tienda**: dos sesiones con nombre parecido → no mezclar sus ramas. Cada arreglo de dinero entra al producto solo con CI 3/3 y revisión de dinero de N1. La devolución doble y la agrupación de cajeras que detectó la sesión local: subirlas a una rama propia con pruebas que fallen antes del arreglo.
3. **Tu frente**: marca neutra y guarda de CI del producto. Sin tocar dinero, API ni `nexora-cloud`.

## Sin entregar (pendiente de Marcos o de subir)
- Respaldo WhatsApp `b3e485e7` (listo, falta su «sí»).
- 4 fichas de maquillaje nuevas en la copia fija (falta su «sí»).
- `f7837b3d` y `producto-arreglos-dinero` (falta subirlos).
- Revisión de cuentas de tienda (DOT-002/004 B) y terminal compartido (A): pendiente de N1; no se activan.
- Despliegue del API (`cd5495d68` → actual): requiere revisión de dinero de N1, cajas cerradas y «listo».
