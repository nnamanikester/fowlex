import { describe, expect, it, vi } from "vitest";

import { generateMetadata } from "./layout";

vi.mock("next/server", () => ({ connection: async () => {} }));
const getCurrentUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser }));
const loadSettings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/page-data", () => ({ loadSettings }));

describe("the portal's tabs", () => {
  it("carry the business's own name for its customers", async () => {
    getCurrentUser.mockResolvedValue({ role: "customer", businessId: "b1" });
    loadSettings.mockResolvedValue({ appName: "", businessName: "Green Acres" });
    expect(await generateMetadata()).toEqual({ title: { template: "%s · Green Acres", default: "Green Acres" } });
    expect(loadSettings).toHaveBeenCalledWith("b1");
  });

  it("leave the default for anyone else", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await generateMetadata()).toEqual({});
  });
});
