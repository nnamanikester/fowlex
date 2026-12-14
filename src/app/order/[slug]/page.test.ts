import { describe, expect, it, vi } from "vitest";

import { generateMetadata } from "./page";

vi.mock("next/server", () => ({ connection: async () => {} }));
const shopOffer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/shop/service", () => ({ shopOffer }));

const props = (slug: string) => ({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) });

describe("the order page's tab", () => {
  it("is in the business's own name, with no Fowlex after it", async () => {
    shopOffer.mockResolvedValue({ farm: { name: "Green Acres" } });
    expect((await generateMetadata(props("green-acres"))).title).toEqual({
      absolute: "Order broilers from Green Acres",
    });
  });

  it("says what it is when there's no such page", async () => {
    shopOffer.mockResolvedValue(null);
    expect((await generateMetadata(props("nope"))).title).toBe("Order page");
  });
});
