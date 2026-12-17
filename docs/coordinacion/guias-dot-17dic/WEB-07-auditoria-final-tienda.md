# WEB-07 · Auditoría final de la tienda MACGEN como usuario real (solo reporte)

Sin rama de código; entrega un documento `docs/coordinacion/AUDITORIA_FINAL_TIENDA_17DIC.md`. Lee `00-LEEME-REGLAS-Y-ORDEN.md`. Úsala **después** de WEB-01 a WEB-05 y sobre la tienda construida con la punta de `nexora-cloud` + `claude/tienda-cot-mezcla` + `claude/amave-17-fotos` (todavía sin publicar).

## Método

Navegador automatizado (Playwright) como cuatro personas: clienta nueva en celular, clienta que cotiza varias áreas, clienta con conexión lenta (throttling 3G), y persona con lector de pantalla/teclado. **Solo lectura:** no hagas pedidos reales, no envíes mensajes de WhatsApp reales (intercepta la apertura de `wa.me`), no registres cuentas reales.

## Recorridos

1. Portada → categoría → ficha → variante → agregar → cotizar → mensaje WhatsApp por área → PDF.
2. Buscador en español: tildes y sin tildes («corse» / «corsé»), plurales, marca, tono; búsqueda sin resultados muestra ayuda.
3. Catálogo completo: ninguna imagen rota, precios con formato RD$ y ITBIS incluido, agotados marcados, ninguna ficha con precio 0 o «NaN».
4. Páginas legales y de contacto: presentes, sin texto de relleno, sin «Norexos» en la tienda (la marca es MACGEN).
5. Rendimiento (Lighthouse, móvil): LCP, CLS 0, peso total de portada; reporta números reales, no «bien».
6. Seguridad básica de la tienda pública: cabeceras (CSP, X-Content-Type-Options, Referrer-Policy), sin claves ni URLs internas en el JS, formularios sin autocompletado de datos sensibles, enlaces externos con `rel="noopener"`.
7. SEO y compartir: título y descripción por página, `og:image`, `sitemap`, `robots`, `lang="es"`.
8. Con las cuentas **apagadas**: ninguna ruta ni texto de cuenta visible; `/api/public/accounts/me` responde 404.

## Entrega

Tabla por hallazgo: severidad (bloquea publicar / arreglar pronto / menor) · dónde · pasos para reproducir · captura · propuesta. Resumen final de una línea: **¿se puede publicar la tienda hoy? sí/no y por qué.** Di qué no pudiste probar (dispositivos reales, Safari iOS, lector de pantalla real).
