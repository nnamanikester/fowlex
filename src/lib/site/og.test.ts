import { describe, expect, it } from "vitest";

import { OG_SIZE, siteOgImage } from "./og";

describe("a page's share image", () => {
  it("is a 1200×630 PNG", async () => {
    const image = await siteOgImage({ kicker: "Pricing", title: "Pay for the farm you run, in naira." });
    expect(image.headers.get("content-type")).toBe("image/png");
    const png = Buffer.from(await image.arrayBuffer());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([OG_SIZE.width, OG_SIZE.height]);
  }, 60_000);

  it("fits a long headline", async () => {
    const image = await siteOgImage({
      kicker: "Sales and invoices",
      title: "Sell in one tap, invoice without typing it twice",
    });
    expect(image.status).toBe(200);
  }, 60_000);
});
