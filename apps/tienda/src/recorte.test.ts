import { describe, expect, it } from "vitest";
import { acceptCutout, removeBackground } from "./recorte";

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

describe("acceptCutout", () => {
  const run = (
    w: number,
    h: number,
    paint: (x: number, y: number) => [number, number, number],
  ) => {
    const data = image(w, h, paint);
    const removed = removeBackground(data, w, h);
    return acceptCutout(data, w, h, removed);
  };

  it("rechaza una imagen totalmente clara", () => {
    expect(run(20, 20, () => [255, 255, 255])).toBe(false);
  });

  it("rechaza un producto claro sobre fondo blanco (se vaciaría)", () => {
    const inBox = (x: number, y: number) => x >= 5 && x < 15 && y >= 5 && y < 15;
    expect(run(20, 20, (x, y) => (inBox(x, y) ? [248, 248, 248] : [255, 255, 255]))).toBe(false);
  });

  it("acepta un producto oscuro que ocupa ~40 % central", () => {
    // 15x15 de 20x20 = 56 % del lienzo (removed 0.44, dentro del tope de 0.5)
    const inBox = (x: number, y: number) => x >= 2 && x < 17 && y >= 2 && y < 17;
    expect(run(20, 20, (x, y) => (inBox(x, y) ? [40, 30, 20] : [255, 255, 255]))).toBe(true);
  });

  it("rechaza si la remoción es menor a 12 % o mayor a 85 %", () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    expect(acceptCutout(data, 4, 4, 0.05)).toBe(false);
    expect(acceptCutout(data, 4, 4, 0.9)).toBe(false);
  });

  it("acepta un producto delgado (labial) aunque el fondo sea más de la mitad", () => {
    // Barra oscura de 6x16 en un lienzo de 20x20: se quita 76 % y el centro queda opaco.
    const inBar = (x: number, y: number) => x >= 7 && x < 13 && y >= 2 && y < 18;
    expect(run(20, 20, (x, y) => (inBar(x, y) ? [150, 30, 50] : [255, 255, 255]))).toBe(true);
  });

  it("rechaza un bote blanco cuyo interior claro se confunde con el fondo (centro vacío)", () => {
    // Contorno oscuro fino abierto abajo: el blanco de dentro se conecta con el fondo y el centro queda transparente.
    const edge = (x: number, y: number) => (x === 5 || x === 14 || y === 3) && x >= 5 && x <= 14 && y >= 3 && y < 17;
    expect(run(20, 20, (x, y) => (edge(x, y) ? [60, 60, 60] : [255, 255, 255]))).toBe(false);
  });
});
