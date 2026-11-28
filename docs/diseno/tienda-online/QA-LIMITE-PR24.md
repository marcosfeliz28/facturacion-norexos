# QA de la plataforma de 20 productos · PR #24

Rama exacta `dot/macgen-v3-8-integration`, commit de aplicación `685e6a3d423c848ae008639045345812a94edfaf`. Chrome aislado, Vite local con `VITE_CATALOG_URL=/catalog.json`, snapshot de 956 productos y sus fotos originales servidas desde la copia privada autorizada. Se evitó usar red, datos reales de ventas, API, pedidos y pagos.

La **primera pasada se descartó**: Vite arrancó sin `VITE_CATALOG_URL` y mostró el mock de desarrollo. Se reinició con la variable indicada y se repitieron los casos con catálogo y fotos reales; solo este resultado figura en `qa-pr24-limite.json`.

Resultado: 8/8 combinaciones de 320/390 CSS px × 0/3/10/20 productos. Se decodificaron 8/8, 11/11, 18/18 o 28/28 imágenes. No hubo desborde horizontal, errores JS, ni solapes entre botones × o entre un × y la foto vecina. Los × miden 44 px; las cuatro entradas de navegación miden al menos 54 px. El pie queda separado de la barra fija al llegar al fondo y `prefers-reduced-motion` elimina la animación. Con Enter se quita un artículo y el foco pasa al siguiente; `aria-live=polite` anuncia el contador en el DOM; se reinsertó para recuperar el total. A 20, el artículo distinto número 21 devuelve `limite`; toque quita uno y deja 19.

Las capturas `pr24-20-320.png` y `pr24-20-390.png` muestran el primer viewport con 20 fotos de las cuatro áreas. El tiempo local hasta `networkidle` osciló entre 1,25 y 1,91 s, sin modelar red o producción. No se verificó el anuncio audible en lector de pantalla ni una zona segura con notch físico. Este QA no cambia código ni acredita merge o publicación.
