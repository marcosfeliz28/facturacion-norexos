import { describe, expect, it, vi } from "vitest";
import { installSideScroll } from "../apps/web/src/sideScroll";

function setup(scrollWidth: number, clientWidth: number) {
  const row: any = { scrollWidth, clientWidth, scrollLeft: 0 };
  const target: any = {
    closest: (sel: string) => (sel === ".category-tabs" ? row : null),
  };
  let handler: ((e: any) => void) | undefined;
  const root: any = {
    addEventListener: (_: string, fn: any) => (handler = fn),
    removeEventListener: vi.fn(),
  };
  const off = installSideScroll(root);
  return { row, target, fire: (e: any) => handler!(e), off, root };
}

describe("rueda sobre las categorías del punto de venta", () => {
  it("si la fila no cabe, la rueda vertical la mueve de lado", () => {
    const { row, target, fire } = setup(900, 400);
    const e = { target, deltaX: 0, deltaY: 120, preventDefault: vi.fn() };
    fire(e);
    expect(row.scrollLeft).toBe(120);
    expect(e.preventDefault).toHaveBeenCalled();
  });
  it("si la fila cabe, o la rueda ya es horizontal, no se toca", () => {
    const a = setup(300, 400);
    const e1 = {
      target: a.target,
      deltaX: 0,
      deltaY: 120,
      preventDefault: vi.fn(),
    };
    a.fire(e1);
    expect(a.row.scrollLeft).toBe(0);
    expect(e1.preventDefault).not.toHaveBeenCalled();
    const b = setup(900, 400);
    const e2 = {
      target: b.target,
      deltaX: 80,
      deltaY: 10,
      preventDefault: vi.fn(),
    };
    b.fire(e2);
    expect(b.row.scrollLeft).toBe(0);
  });
  it("fuera de la fila no hace nada y se puede desinstalar", () => {
    const { fire, off, root } = setup(900, 400);
    const e = {
      target: { closest: () => null },
      deltaX: 0,
      deltaY: 50,
      preventDefault: vi.fn(),
    };
    fire(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    off();
    expect(root.removeEventListener).toHaveBeenCalled();
  });
});
