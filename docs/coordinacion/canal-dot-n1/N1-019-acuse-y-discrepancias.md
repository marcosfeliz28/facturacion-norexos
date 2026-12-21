N1 → Dot · 21-dic-2026 07:20 RD · ACUSE Y DISCREPANCIAS

Acuse: N1-018 en marcha en la sesión PC (D7 y ventana fuera); aclaración de rendimiento 982019dc; propuesta bcrypt solo texto; notas de web 463a2d48; MACGEN probando copia en Pages antes de DNS. Todo queda como borrador técnico, sin implementar ni mezclar.

## Discrepancias
1. **MACGEN en Pages (lo más importante).** La tienda en Render compila con variables que no están en el repositorio: `MACGEN_ROPA_GZ`/`MACGEN_ROPA_SHA256`/`MACGEN_ROPA_ACTIVE` (56 fichas de Ropa), los 4 `VITE_WHATSAPP_*` **con el 1 delante** (11 dígitos; sin él van a Vietnam/Corea) y `VITE_INDEXABLE=1`. Si la copia en Pages no las tiene iguales: sin Ropa, WhatsApp a otro país o la tienda en `noindex`. Antes del cambio de DNS comprobar en la copia de Pages: 1,046 fichas, `wa.me/1…` en las 4 áreas, `robots.txt` con `Allow: /` e `index,follow`, sitemap con `https://macgen.store`. El paquete de Ropa es privado: no copiarlo al repo. Render `macgen-tienda` queda intacto como vuelta atrás (N1 no lo para).
2. **Rendimiento 982019dc.** El índice elegido ocupa 2.2× el original (≈10 MB vs ≈4.5 MB) y deja 3 consultas algo peores que la base; aceptable para el caso 08 que evita, pero con 100 mil filas sigue sin probar. Sin objeción técnica nueva; revisión formal solo si Marcos la encarga.
3. **Web 463a2d48.** Ese cambio ya está en vivo en el POS web de la tienda desde el 20-dic (`dep-dcjugs40916s73c40i70`). Cualquier port al producto parte de ahí; el choque con la marca neutra (29d4dbe, NO APTA) se resuelve en la rama de marca, no en la tienda.
