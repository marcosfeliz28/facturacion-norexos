// LOYALTY_ENABLED con valores raros. Criterio ACTUAL (no se cambia): se
// recorta el texto, se pasa a minúsculas y solo «true», «1» y «on» lo
// encienden. Cualquier otra cosa («yes», «si», «enabled», vacío) lo deja apagado.
import { afterEach, describe, expect, it } from "vitest";
import { loyaltyEnabled } from "../apps/api/src/loyalty";

const original = process.env.LOYALTY_ENABLED;
afterEach(() => {
  if (original === undefined) delete process.env.LOYALTY_ENABLED;
  else process.env.LOYALTY_ENABLED = original;
});
const withValue = (value: string | undefined) => {
  if (value === undefined) delete process.env.LOYALTY_ENABLED;
  else process.env.LOYALTY_ENABLED = value;
  return loyaltyEnabled();
};

describe("loyaltyEnabled (interruptor del beneficio y de las cuentas)", () => {
  it.each(["true", "TRUE", "True", " true ", "1", "on", "ON", "\ttrue\n"])(
    "%j enciende",
    (value) => {
      expect(withValue(value)).toBe(true);
    },
  );
  it.each([
    undefined,
    "",
    " ",
    "false",
    "0",
    "off",
    "yes",
    "YES",
    "y",
    "si",
    "sí",
    "enabled",
    "truee",
    "tru",
    "2",
  ])("%j deja apagado", (value) => {
    expect(withValue(value)).toBe(false);
  });
});
