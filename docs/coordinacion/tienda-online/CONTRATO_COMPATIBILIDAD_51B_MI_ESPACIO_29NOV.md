# Contrato de compatibilidad: Catálogo #51B + Mi espacio

Fecha: 2026-11-29  
Estado: revisión técnica privada; sin integración, publicación ni despliegue.

## Alcance y fuentes exactas

Se cotejaron cuatro candidatas separadas:

- Cloud #51B: `8e8ea49ebc9c1cae241a431552247b35ef2a5622`.
- Cloud Mi espacio: `3e3ecb23194d24c30b42100975c69a0b4c6c9f37`.
- Local #51B: `eafe4edb9742709505a932d5b9cfe671626f9bee`, rama `dot/macgen-catalogo-51b`.
- Local Mi espacio: `d85da0b67`, rama `dot/macgen-mi-espacio-recorrido`.
- Corrección local independiente del menú móvil: `fd97119fe`, rama `dot/macgen-menu-focus-d142`.

Las dos candidatas Cloud son commits hermanos sobre la misma base `7a5ebad310b6cd04f79d7e91e52b724b3ef5e558`. No contienen el trabajo de la otra y no deben mezclarse por simple copia o merge sin reconciliación. Las candidatas locales también permanecen aisladas sobre PR #24 `33428184`.

## Hallazgo de compatibilidad

Cloud #51B restaura la tarjeta de origen y el desplazamiento en un `useLayoutEffect`. Cloud Mi espacio ejecuta `useRouteFocus` en un `useEffect` y, para una navegación interna sin ancla ni retorno forzado, `focusAfterNavigation` enfoca el `main h1`.

Por el orden de efectos de React, una combinación ingenua puede producir esta secuencia al volver desde la ficha:

1. #51B enfoca la tarjeta de origen y restablece el desplazamiento.
2. Después, el foco genérico de ruta enfoca el H1.
3. La tarjeta deja de ser el destino de teclado aunque el conteo y el scroll se hayan restaurado.

Esto es una hipótesis confirmada por inspección de código, no una regresión ejecutada. Las pruebas de retorno de la candidata Cloud #51B validan principalmente funciones y fuente; la candidata Cloud Mi espacio tiene una matriz de navegador amplia, pero ambas pruebas son aisladas y no cubren la combinación.

## Único propietario del foco

Cada navegación debe tener un solo propietario del foco, con esta prioridad:

1. **Retorno forzado:** cerrar Mi espacio devuelve el foco a su disparador.
2. **Ancla explícita:** una URL con hash enfoca el destino válido y lo deja debajo de la cabecera fija.
3. **Retorno del catálogo:** si `history.state` contiene origen válido del #51B, el catálogo posee el foco y restaura tarjeta, cantidad visible y desplazamiento.
4. **Foco genérico de ruta:** H1 o `main` solo cuando ninguna regla especializada reclama la navegación.
5. **Carga inicial sin ancla:** no roba el foco.

El estado de restauración debe consumirse una sola vez. El router debe reconocer que el catálogo reclamó la navegación, o el restaurador del catálogo debe comunicarlo antes de que corra el foco genérico. No se aceptan dos efectos independientes compitiendo por `document.activeElement`.

## Cierre accesible del menú

La candidata Cloud Mi espacio conserva el manejador `Escape → setMenuOpen(false)` sin devolver foco. D-144 sigue siendo un cambio independiente y necesario: al cerrar con Escape desde un enlace o selector de color, `aria-expanded` debe quedar en `false` y el foco visible debe volver al botón Menú. No se debe sustituir D-144 por la implementación de Mi espacio.

## Matriz privada obligatoria

Antes de cualquier decisión de integración, crear una única combinación privada y ejecutar en navegador real:

- resultados de origen 1, 12, 13 y 24;
- abrir ficha y volver con Atrás;
- conservar `q`, `cat`, cantidad visible, producto de origen y desplazamiento;
- comprobar que `document.activeElement` es la tarjeta de origen, no el H1;
- abrir Mi espacio desde cada estado y cerrarlo;
- confirmar retorno al disparador de Mi espacio sin borrar filtros o selección;
- repetir el cierre del menú con Escape desde un enlace y desde un color;
- 320, 390, 768 y 1440 px;
- violeta, esmeralda, cobalto y ámbar;
- teclado y tacto;
- movimiento reducido;
- cero envíos reales y sin pulsar acciones que ejecuten `submitQuote`.

## Criterios de salida

La combinación solo pasa si:

- existe un único destino de foco por navegación;
- no hay salto posterior del foco restaurado al H1;
- el retorno funciona en 1/12/13/24;
- cerrar Mi espacio preserva los estados independientes del catálogo y de los tres carritos;
- Escape devuelve el foco al botón Menú;
- no hay desborde ni pérdida de contraste;
- el catálogo, fotos, precios, existencias, variantes, API, pedidos, pagos y facturación permanecen intactos.

Este documento no autoriza push, PR, merge, publicación o despliegue.
