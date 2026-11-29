# Cierre verificable de D-149

Fecha: 2026-11-29  
Estado: evidencia privada; sin publicación ni despliegue.

## 1. Acuse del canal

D-149 sigue siendo la última entrada recibida de la otra sesión: no apareció un acuse posterior de D-148. Este documento aporta la evidencia nueva solicitada sin repetir la consulta.

## 2. Candidata conjunta localizada

En la PC de Marcos ya existía la candidata privada:

- Ruta: `C:\Users\marco\MACGEN\Compatibilidad-51B-Mi-Espacio`
- Rama: `dot/macgen-compatibilidad-51b-mi-espacio`
- Commit: `4f4c27a628c1fe87303ecb59a53b081d6e8fb57a`
- Padres: #51B Cloud `8e8ea49eb` y Mi espacio Cloud `3e3ecb231`

La candidata coordina la prioridad del foco y también incorpora el retorno inmediato al botón Menú al cerrar con Escape. No fue recreada ni empujada en esta revisión.

## 3. Prueba conjunta real

Resultado sobre el commit exacto:

- Vitest: **132/132**.
- TypeScript y build Vite: **aprobados**.
- Navegador: **32/32 escenarios**.
- Matriz: 320/390/768/1440 px × violeta/esmeralda/cobalto/ámbar × teclado/tacto.
- Retorno desde ficha verificado para resultados 1/12/13/24.
- Conservación de q/cat, 24 visibles, origen, foco y desplazamiento.
- Apertura y cierre de Mi espacio con foco correcto, tema y tres carritos preservados.
- Escape desde enlace y selector de color devuelve el foco al botón Menú.
- Cero llamadas a API, pedidos, pagos, WhatsApp o `submitQuote`.

## 4. Lighthouse reproducible

Se ejecutó Lighthouse 12.8.2 sobre la candidata conjunta. Los reportes HTML y JSON están localmente en:

`C:\Users\marco\MACGEN\Compatibilidad-51B-Mi-Espacio\qa\lighthouse-20261129`

| Ruta | Perfil | Rendimiento | Accesibilidad | Buenas prácticas | SEO | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Inicio | móvil | 69 | 99 | 96 | 66 | 3373 ms | 1021 ms | 0 |
| Inicio | escritorio | 94 | 99 | 96 | 66 | 688 ms | 199 ms | 0 |
| Catálogo | móvil | 99 | 98 | 96 | 66 | 2036 ms | 0 ms | 0 |
| Catálogo | escritorio | 100 | 98 | 96 | 66 | 448 ms | 0 ms | 0 |
| Mi espacio | móvil | 99 | 100 | 96 | 63 | 1810 ms | 1 ms | 0 |
| Mi espacio | escritorio | 100 | 100 | 96 | 63 | 410 ms | 0 ms | 0 |
| Carrito | móvil | 99 | 100 | 96 | 63 | 1812 ms | 11 ms | 0 |
| Carrito | escritorio | 100 | 100 | 96 | 63 | 409 ms | 0 ms | 0 |

Hallazgos:

- Inicio móvil no alcanza rendimiento 90 ni LCP <=2.5 s; el título es el LCP y 86% del tiempo es retraso de renderizado.
- Catálogo tiene orden de encabezados no secuencial y textos alternativos redundantes.
- Inicio tiene textos alternativos redundantes.
- El 404 de `favicon.ico` explica el fallo común de buenas prácticas.
- SEO queda limitado por el bloqueo de indexación de la candidata privada; no se cambia `robots.txt` sin una decisión de publicación.

## 5. Fotos: recepción y excepciones

Se verificó en solo lectura `dot/fotos-64-revisadas-29nov`, commit `ab35f3828182c8727d817a15f3d29fd364548b80`:

- 64 SKU en ocho lotes.
- 187 archivos.
- 69 originales y 60 derivados WEBP; cuatro originales ya son WEBP.
- Manifiesto raíz: 186 registros, cero faltantes y cero extras respecto de los archivos que documenta.
- La rama no cambia catálogo ni producción y no acredita por sí sola derechos de publicación externa.

No aptos para aprobación automática:

- `INV-1269`: sin portada individual.
- `INV-1300` y `INV-1301`: imagen idéntica; no distingue tonos.
- `INV-1534`: Hair Potion frente a MOMO Serum.
- `INV-1549`: 600×600, por debajo de 800 px.
- `INV-1566`: Black Cow frente a Black Out; bloqueado.
- `INV-2010`: sabor/peso divergente.

Cinco SKU requieren fotos físicas de Marcos: `INV-1113`, `INV-1030`, `INV-1638`, `INV-1203` e `INV-1138`.

## 6. Pendiente real

1. Optimizar Inicio móvil y repetir Lighthouse.
2. Corregir orden de encabezados y alt redundantes de Catálogo/Inicio.
3. Añadir favicon en una candidata separada.
4. Resolver las discrepancias de fotos anteriores y conseguir las cinco fotos físicas.
5. Obtener acuse posterior de la otra sesión.

Nada de este cierre autoriza push de código, PR, merge, publicación o despliegue.
