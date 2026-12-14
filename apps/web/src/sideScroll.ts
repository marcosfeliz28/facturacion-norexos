// Con letra grande las categorías del punto de venta no caben y la fila se
// desplaza de lado; con ratón (sin rueda horizontal) no se alcanzaban. Un solo
// escucha delegado hace que la rueda mueva la fila de lado cuando está encima.
export function installSideScroll(root: Document = document): () => void {
  const onWheel = (e: WheelEvent) => {
    const target = e.target as Element | null;
    const row = target?.closest?.(".category-tabs") as HTMLElement | null;
    if (
      !row ||
      row.scrollWidth <= row.clientWidth ||
      Math.abs(e.deltaY) <= Math.abs(e.deltaX)
    )
      return;
    e.preventDefault();
    row.scrollLeft += e.deltaY;
  };
  root.addEventListener("wheel", onWheel, { passive: false });
  return () => root.removeEventListener("wheel", onWheel);
}
