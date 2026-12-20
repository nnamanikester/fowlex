import { crc32, inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { ATLAS, atlasPixels, PALETTE, rgbOf, swatch, uvOf } from "./palette";
import { encodePng } from "./png";

describe("the palette", () => {
  it("has 16 to 32 distinct, named colours, filling the atlas", () => {
    expect(PALETTE.length).toBeGreaterThanOrEqual(16);
    expect(PALETTE.length).toBeLessThanOrEqual(ATLAS.columns * ATLAS.rows);
    expect(new Set(PALETTE.map((s) => s.name)).size).toBe(PALETTE.length);
    expect(new Set(PALETTE.map((s) => s.hex)).size).toBe(PALETTE.length);
    for (const s of PALETTE) expect(s.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("is built on Fowlex's brand colours", () => {
    expect(swatch("charcoal").hex).toBe("#0e212a");
    expect(swatch("comb-red").hex).toBe("#ba2234");
    expect(swatch("cream").hex).toBe("#fbf6ee");
    expect(swatch("brand-teal").hex).toBe("#3a7a92");
  });

  it("refuses a colour it doesn't have", () => {
    expect(() => swatch("barn-red")).toThrow("no swatch named barn-red");
  });
});

describe("the atlas", () => {
  it("puts each swatch's centre in its own cell", () => {
    expect(uvOf("charcoal")).toEqual([1 / 16, 1 / 8]);
    expect(uvOf("laterite")).toEqual([7.5 / 8, 1 / 8]);
    expect(uvOf("lamp")).toEqual([7.5 / 8, 3.5 / 4]);
  });

  it("paints the colour at every swatch's UV centre", () => {
    const pixels = atlasPixels();
    expect(pixels.length).toBe(ATLAS.size * ATLAS.size * 3);
    for (const s of PALETTE) {
      const [u, v] = uvOf(s.name);
      const at = (Math.floor(v * ATLAS.size) * ATLAS.size + Math.floor(u * ATLAS.size)) * 3;
      expect([...pixels.subarray(at, at + 3)]).toEqual(rgbOf(s.hex));
    }
  });

  it("leaves cells with no swatch magenta", () => {
    const pixels = atlasPixels(PALETTE.slice(0, 1));
    expect([...pixels.subarray(0, 3)]).toEqual(rgbOf("#0e212a"));
    expect([...pixels.subarray(pixels.length - 3)]).toEqual([255, 0, 255]);
  });
});

describe("writing a PNG", () => {
  it("writes the header, the pixels row by row, and checksums", () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
    const png = encodePng(2, 2, rgb);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.toString("latin1", 12, 16)).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(2);

    const idatLength = png.readUInt32BE(33);
    expect(png.toString("latin1", 37, 41)).toBe("IDAT");
    const rows = inflateSync(png.subarray(41, 41 + idatLength));
    expect([...rows]).toEqual([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
    expect(png.readUInt32BE(41 + idatLength)).toBe(crc32(png.subarray(37, 41 + idatLength)));
    expect(png.toString("latin1", png.length - 8, png.length - 4)).toBe("IEND");
  });

  it("refuses pixels that don't match the size", () => {
    expect(() => encodePng(2, 2, new Uint8Array(3))).toThrow("don't match");
  });
});
