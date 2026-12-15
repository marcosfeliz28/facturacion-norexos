# MACGEN · Inventario y especiales · 15 dic 2026
Base local 5b30f9faf8ec765e3e30584a017d1a9899a0d2fb. Sin despliegue.
## Prueba privada en PowerShell desde apps/tienda
    $env:VITE_CATALOG_API_URL='/api/public/catalog'
    npm.cmd run build
    Remove-Item Env:VITE_CATALOG_API_URL
    node scripts/preview-catalogo-local.mjs

El servidor de prueba escucha en 127.0.0.1:4379. La única llamada externa del intermediario es GET del catálogo público de nexora-pos-web.onrender.com, sin cabeceras del cliente. No reutilizar dist de esta prueba para publicar.
## Evidencia
292 pruebas de tienda aprobadas, compilación con 973 entradas. Se observó cantidad en nueve de las primeras doce tarjetas de Suplementos. Ante 503 simulado, se mostró aviso y se conservó la selección de una línea. Recuperación mediante evento online. Colageno devolvió cinco resultados en la prueba con API y se conservó el término. Especiales vacío sin desbordes a 320, 390, 768, 800, 1024, 1101, 1440. Se verificó el catálogo por GET con 984 productos, 955 IDs compartidos con los 963 de la copia estática. Verificar las 29 altas y 8 ausencias antes de producción. La API limita las cantidades a 99+. Refresco cada minuto con la pestaña visible, caché adicional del servidor.
## Para Norexos 1
- Validación primero. Configurar PUBLIC_CATALOG_ORIGINS en API conservando los orígenes previos. Confirmar que la política connect-src permite el origen y configurar VITE_CATALOG_API_URL=https://nexora-pos-web.onrender.com/api/public/catalog. Validar respuesta desde navegador sin el servidor local. Revisar búsqueda original abb6eb07a si aparece.
- Activar avisos solo con migración, proveedor y remitente validados, consentimiento y baja probados. Revisar docs/tienda/AVISOS_REPOSICION.md. El endpoint de estado devolvió 404.
- Revisar docs/operacion/FIDELIDAD_CUENTAS.md. El POS web 2141a2fc no contiene applyLoyalty. Falta integrar vista previa y total esperado antes de activar el beneficio. Verificar el mínimo de margen y excepciones con Marcos.
- Mantener WhatsApp de validación sin envíos. En producción hay tres variables de destino, falta cotejarlas con cada asesora.
- Especiales usa scripts/ESPECIALES.md. Falta recibir fotos, validar productos y fechas y disponer de ImageMagick. El manifiesto está vacío.
- No abrir PostgreSQL. Pendientes pruebas de integración y CI del nuevo candidato antes de desplegar.
