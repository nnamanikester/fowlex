import { describe, expect, it, vi } from "vitest";

import { generateMetadata } from "./page";

vi.mock("next/server", () => ({ connection: async () => {} }));
const payPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/collections/service", () => ({ payPage, returnFromCheckout: vi.fn() }));
vi.mock("@/lib/paystack/client", () => ({ paystackMode: () => "test" }));

const props = (token: string) => ({ params: Promise.resolve({ token }), searchParams: Promise.resolve({}) });

describe("the pay link's tab", () => {
  it("names the business the bill is from, with no Fowlex after it", async () => {
    payPage.mockResolvedValue({ farm: { name: "Green Acres" } });
    expect(await generateMetadata(props("abc"))).toEqual({
      title: { absolute: "Pay Green Acres" },
      robots: { index: false },
    });
  });

  it("says what it is when the link doesn't work", async () => {
    payPage.mockResolvedValue(null);
    expect((await generateMetadata(props("nope"))).title).toBe("Pay your invoice");
  });
});
