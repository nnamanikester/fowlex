import { describe, expect, it } from "vitest";

import {
  alignmentPositions,
  dataCodewords,
  dataPositions,
  formatBits,
  functionPatterns,
  makeQr,
  MASKS,
  qrPath,
  rawDataModules,
  rsDivisor,
  rsRemainder,
  versionBits,
} from "./qr";

// Level M, per version: blocks and error correction per block (ISO 18004 table 9).
const ECC_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];

/**
 * Reads a symbol back the way a scanner would (without repairing damage): the format bits, the data
 * modules in order with the mask taken off, the blocks un-interleaved and each checked against its
 * error correction, then the byte-mode text.
 */
function read(modules: boolean[][]): { text: string; mask: number } {
  const size = modules.length;
  const version = (size - 17) / 4;
  let format = 0;
  const firstCopy: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  firstCopy.forEach(([x, y], i) => (format |= (modules[y][x] ? 1 : 0) << i));
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((m) => formatBits(m) === format);
  if (mask === undefined) throw new Error("Unreadable format bits.");

  const grid = functionPatterns(version, mask);
  const bits = dataPositions(grid).map(([x, y]) => modules[y][x] !== MASKS[mask](x, y));
  const raw = Math.floor(rawDataModules(version) / 8);
  const words = Array.from({ length: raw }, (_, i) =>
    bits.slice(i * 8, i * 8 + 8).reduce((n, b) => (n << 1) | (b ? 1 : 0), 0),
  );

  const blocks = ECC_BLOCKS[version];
  const ecc = ECC_PER_BLOCK[version];
  const shortBlocks = blocks - (raw % blocks);
  const shortLength = Math.floor(raw / blocks);
  // Codeword i of every block in turn; short blocks have no codeword at the last data position.
  const split: number[][] = Array.from({ length: blocks }, () => []);
  let k = 0;
  for (let i = 0; i < shortLength + 1; i++)
    for (let j = 0; j < blocks; j++) if (i !== shortLength - ecc || j >= shortBlocks) split[j].push(words[k++]);
  const divisor = rsDivisor(ecc);
  const data: number[] = [];
  for (const block of split) {
    const body = block.slice(0, block.length - ecc);
    expect(rsRemainder(body, divisor)).toEqual(block.slice(block.length - ecc));
    data.push(...body);
  }

  const stream = data.flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >>> (7 - i)) & 1));
  const take = (n: number) => stream.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  expect(take(4)).toBe(0b0100);
  const length = take(version <= 9 ? 8 : 16);
  const bytes = Uint8Array.from({ length }, () => take(8));
  return { text: new TextDecoder().decode(bytes), mask };
}

describe("QR codes", () => {
  it("has the right capacity per version (level M)", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
    expect(rawDataModules(1)).toBe(208);
    expect(alignmentPositions(1)).toEqual([]);
    expect(alignmentPositions(2)).toEqual([6, 18]);
    expect(alignmentPositions(7)).toEqual([6, 22, 38]);
    expect(alignmentPositions(10)).toEqual([6, 28, 50]);
  });

  it("uses the standard's format and version bits", () => {
    // ISO 18004 annex C: level M, mask 0 is 101010000010010; version 7 is 000111110010010100.
    expect(formatBits(0)).toBe(0b101010000010010);
    expect(versionBits(7)).toBe(0b000111110010010100);
  });

  it("makes error correction a decoder accepts (the standard's example)", () => {
    // ISO 18004 annex I: "01234567" at 1-M.
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(rsRemainder(data, rsDivisor(10))).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });

  it.each([
    "hi",
    "otpauth://totp/Fowlex%20Admin%3Aada%40fowlex.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Fowlex+Admin&algorithm=SHA1&digits=6&period=30",
    "x".repeat(200),
  ])("reads back what it was given (%#)", (text) => {
    const qr = makeQr(text);
    expect(qr.size).toBe(qr.version * 4 + 17);
    expect(qr.modules).toHaveLength(qr.size);
    const back = read(qr.modules);
    expect(back.text).toBe(text);
    expect(back.mask).toBe(qr.mask);
    // Finder patterns in three corners: a dark ring around a light ring around a dark centre.
    for (const [x, y] of [
      [0, 0],
      [qr.size - 7, 0],
      [0, qr.size - 7],
    ]) {
      expect(qr.modules[y][x]).toBe(true);
      expect(qr.modules[y + 1][x + 1]).toBe(false);
      expect(qr.modules[y + 3][x + 3]).toBe(true);
    }
  });

  it("picks the smallest version that fits, and refuses what doesn't fit", () => {
    expect(makeQr("a").version).toBe(1);
    expect(makeQr("a".repeat(14)).version).toBe(1);
    expect(makeQr("a".repeat(15)).version).toBe(2);
    expect(makeQr("a".repeat(213)).version).toBe(10);
    expect(() => makeQr("a".repeat(214))).toThrow("too long");
  });

  it("draws the dark modules as one path, inside a quiet zone", () => {
    const qr = makeQr("hi");
    const path = qrPath(qr);
    expect(path.startsWith("M4 4h1v1h-1z")).toBe(true);
    expect(path.match(/M/g)).toHaveLength(qr.modules.flat().filter(Boolean).length);
  });
});
