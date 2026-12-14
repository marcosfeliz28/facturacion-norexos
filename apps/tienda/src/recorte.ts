/**
 * Recorte del fondo claro de una foto de producto, solo para la vista 3D de «Tu selección».
 * Las fotos del catálogo no cambian: se recorta una copia en un canvas del navegador.
 */

/** Pinta transparente el fondo claro conectado con el borde (relleno por inundación). Devuelve la fracción quitada. */
export function removeBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  threshold = 246,
): number {
  const isBg = (i: number) => {
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!;
    return (
      r >= threshold &&
      g >= threshold &&
      b >= threshold &&
      Math.max(r, g, b) - Math.min(r, g, b) < 18
    );
  };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  let removed = 0;
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p] || !isBg(p * 4)) continue;
    seen[p] = 1;
    data[p * 4 + 3] = 0;
    removed++;
    const x = p % w,
      y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  // Borde suave: el píxel que toca el fondo queda semitransparente.
  for (let p = 0; p < w * h; p++) {
    if (seen[p]) continue;
    const x = p % w;
    if (
      (x > 0 && seen[p - 1]) ||
      (x < w - 1 && seen[p + 1]) ||
      seen[p - w] ||
      seen[p + w]
    )
      data[p * 4 + 3] = 150;
  }
  return removed / (w * h);
}

/** Acepta el recorte solo si es plausible: quita entre 12 % y 85 %, no perfora el centro (un producto claro que se vacía, p. ej. un bote blanco, falla aquí) y deja producto visible. */
export function acceptCutout(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  removed: number,
): boolean {
  // 85 %: con 50 % los labiales y tenis delgados (fondo > 50 %) perdían el 3D; el centro protege a los productos claros.
  if (removed < 0.12 || removed > 0.85) return false;
  const x0 = Math.floor(w * 0.35),
    x1 = Math.ceil(w * 0.65),
    y0 = Math.floor(h * 0.35),
    y1 = Math.ceil(h * 0.65);
  let centerTotal = 0,
    centerClear = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      centerTotal++;
      if (data[(y * w + x) * 4 + 3] === 0) centerClear++;
    }
  if (centerTotal > 0 && centerClear / centerTotal > 0.2) return false;
  let visible = 0;
  for (let p = 0; p < w * h; p++) if (data[p * 4 + 3]! > 0) visible++;
  // 8 %: un labial delgado ocupa poco lienzo; el centro opaco ya protege a los productos claros.
  return visible / (w * h) >= 0.08;
}

const cache = new Map<string, Promise<string | null>>();

/** PNG recortado (data URL) o null si la foto no tiene fondo claro (p. ej. foto tomada en la tienda). */
export function cutout(url: string): Promise<string | null> {
  let job = cache.get(url);
  if (!job) {
    job = new Promise<string | null>((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        try {
          const scale = Math.min(
            1,
            320 / Math.max(img.naturalWidth, img.naturalHeight),
          );
          const w = Math.max(1, Math.round(img.naturalWidth * scale)),
            h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, w, h);
          const pixels = ctx.getImageData(0, 0, w, h);
          const removed = removeBackground(pixels.data, w, h);
          if (!acceptCutout(pixels.data, w, h, removed)) return resolve(null);
          ctx.putImageData(pixels, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cache.set(url, job);
  }
  return job;
}
