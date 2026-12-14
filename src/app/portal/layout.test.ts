import type * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { generateMetadata, PortalBrand } from "./layout";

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

describe("the portal's colours", () => {
  it("are the business's for its customers, and Fowlex's for anyone else or a business without any", async () => {
    getCurrentUser.mockResolvedValue({ role: "customer", businessId: "b1" });
    loadSettings.mockResolvedValue({ brand: { primary: "#1F6F43", accent: null, theme: null } });
    const style = (await PortalBrand()) as React.ReactElement<{
      palette: { primary: { base: string } } | null;
      publicPage: boolean;
    }>;
    expect(style.props.palette?.primary.base).toBe("#1F6F43");
    expect(style.props.publicPage).toBe(true);

    loadSettings.mockResolvedValue({ brand: { primary: null, accent: null, theme: null } });
    expect(((await PortalBrand()) as React.ReactElement<{ palette: unknown }>).props.palette).toBeNull();

    getCurrentUser.mockResolvedValue({ role: "owner", businessId: "b1" });
    expect(await PortalBrand()).toBeNull();
  });
});
