import { describe, expect, it } from "vitest";
import { removeBackground } from "./recorte";

function image(
  w: number,
  h: number,
  paint: (x: number, y: number) => [number, number, number],
) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return data;
}
const alpha = (data: Uint8ClampedArray, w: number, x: number, y: number) =>
  data[(y * w + x) * 4 + 3];

describe("recorte de fondo para la plataforma 3D", () => {
  it("quita el blanco conectado al borde y conserva el producto, incluido su blanco interior", () => {
    // Producto oscuro de 4x4 en el centro de un lienzo blanco de 8x8, con un punto blanco dentro.
    const data = image(8, 8, (x, y) =>
      x >= 2 && x <= 5 && y >= 2 && y <= 5 && !(x === 3 && y === 3)
        ? [40, 30, 20]
        : [255, 255, 255],
    );
    const removed = removeBackground(data, 8, 8);
    expect(removed).toBeCloseTo(48 / 64);
    expect(alpha(data, 8, 0, 0)).toBe(0);
    expect(alpha(data, 8, 4, 4)).toBe(255);
    expect(alpha(data, 8, 3, 3)).toBe(255); // el blanco encerrado no es fondo
    expect(alpha(data, 8, 2, 4)).toBe(150); // borde suavizado
  });

  it("una foto sin fondo claro (tomada en la tienda) casi no se recorta", () => {
    const data = image(6, 6, () => [120, 90, 60]);
    expect(removeBackground(data, 6, 6)).toBe(0);
  });
});
