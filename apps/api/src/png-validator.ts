import { inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;

const BIT_DEPTHS: Record<number, readonly number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

function passSize(
  width: number,
  height: number,
  bitsPerPixel: number,
  startX = 0,
  startY = 0,
  stepX = 1,
  stepY = 1,
) {
  const passWidth = width > startX ? Math.ceil((width - startX) / stepX) : 0;
  const passHeight = height > startY ? Math.ceil((height - startY) / stepY) : 0;
  if (!passWidth || !passHeight) return { bytes: 0, rows: 0, rowBytes: 0 };
  const rowBytes = Math.ceil((passWidth * bitsPerPixel) / 8);
  return {
    bytes: passHeight * (rowBytes + 1),
    rows: passHeight,
    rowBytes,
  };
}

/** Valida la estructura y los datos comprimidos de un PNG antes de decodificarlo. */
export function isValidPng(input: Buffer): boolean {
  try {
    if (input.length < 45 || !input.subarray(0, 8).equals(PNG_SIGNATURE))
      return false;

    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = -1;
    let interlace = 0;
    let paletteEntries = 0;
    let sawHeader = false;
    let sawPalette = false;
    let sawData = false;
    let dataEnded = false;
    let sawEnd = false;
    const compressed: Buffer[] = [];

    while (offset < input.length) {
      if (input.length - offset < 12) return false;
      const length = input.readUInt32BE(offset);
      const chunkEnd = offset + 12 + length;
      if (!Number.isSafeInteger(chunkEnd) || chunkEnd > input.length)
        return false;
      const typeBytes = input.subarray(offset + 4, offset + 8);
      if (
        [...typeBytes].some(
          (byte) =>
            !((byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122)),
        ) ||
        (typeBytes[2] & 0x20) !== 0
      )
        return false;
      const type = typeBytes.toString("ascii");
      const data = input.subarray(offset + 8, offset + 8 + length);

      if (!sawHeader && type !== "IHDR") return false;
      if (sawEnd) return false;
      if (sawData && type !== "IDAT") dataEnded = true;

      if (type === "IHDR") {
        if (sawHeader || length !== 13) return false;
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
        bitDepth = data[8];
        colorType = data[9];
        interlace = data[12];
        if (
          !width ||
          !height ||
          width * height > MAX_PIXELS ||
          !BIT_DEPTHS[colorType]?.includes(bitDepth) ||
          data[10] !== 0 ||
          data[11] !== 0 ||
          (interlace !== 0 && interlace !== 1)
        )
          return false;
        sawHeader = true;
      } else if (type === "PLTE") {
        if (
          sawPalette ||
          sawData ||
          colorType === 0 ||
          colorType === 4 ||
          length === 0 ||
          length > 768 ||
          length % 3 !== 0
        )
          return false;
        paletteEntries = length / 3;
        if (colorType === 3 && paletteEntries > 1 << bitDepth) return false;
        sawPalette = true;
      } else if (type === "IDAT") {
        if (dataEnded || (colorType === 3 && !sawPalette)) return false;
        sawData = true;
        compressed.push(data);
      } else if (type === "IEND") {
        if (!sawData || length !== 0) return false;
        sawEnd = true;
      } else if ((typeBytes[0] & 0x20) === 0) {
        // Un chunk crítico desconocido no se puede interpretar con seguridad.
        return false;
      }

      offset = chunkEnd;
    }

    if (!sawHeader || !sawData || !sawEnd || offset !== input.length)
      return false;
    const bitsPerPixel = CHANNELS[colorType] * bitDepth;
    const passes =
      interlace === 0
        ? [passSize(width, height, bitsPerPixel)]
        : ADAM7.map(([x, y, dx, dy]) =>
            passSize(width, height, bitsPerPixel, x, y, dx, dy),
          );
    const expectedSize = passes.reduce((sum, pass) => sum + pass.bytes, 0);
    if (
      !Number.isSafeInteger(expectedSize) ||
      expectedSize <= 0 ||
      expectedSize > MAX_DECOMPRESSED_BYTES
    )
      return false;

    const compressedData = Buffer.concat(compressed);
    const inflated = inflateSync(compressedData, {
      maxOutputLength: expectedSize,
      info: true,
    }) as unknown as {
      buffer: Buffer;
      engine: { bytesWritten: number };
    };
    const decoded = inflated.buffer;
    if (inflated.engine.bytesWritten !== compressedData.length) return false;
    if (decoded.length !== expectedSize) return false;
    let decodedOffset = 0;
    for (const pass of passes) {
      for (let row = 0; row < pass.rows; row++) {
        if (decoded[decodedOffset] > 4) return false;
        decodedOffset += pass.rowBytes + 1;
      }
    }
    return decodedOffset === decoded.length;
  } catch {
    return false;
  }
}
