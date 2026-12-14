import type * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { generateMetadata, PortalBrand, PortalOpen } from "./layout";
import { CORE_FEATURES, FEATURE_KEYS } from "@/lib/plans/features";

vi.mock("next/server", () => ({ connection: async () => {} }));
const getCurrentUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser }));
const loadSettings = vi.hoisted(() => vi.fn());
const loadEntitlements = vi.hoisted(() => vi.fn(async () => ({ features: FEATURE_KEYS as string[] })));
vi.mock("@/lib/page-data", () => ({ loadSettings, loadEntitlements }));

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

  it("are Fowlex's when the business's plan doesn't include its own colours", async () => {
    getCurrentUser.mockResolvedValue({ role: "customer", businessId: "b1" });
    loadSettings.mockResolvedValue({ brand: { primary: "#1F6F43", accent: null, theme: null } });
    loadEntitlements.mockResolvedValueOnce({ features: CORE_FEATURES });
    expect(((await PortalBrand()) as React.ReactElement<{ palette: unknown }>).props.palette).toBeNull();
  });
});

describe("the portal on a plan without contracts", () => {
  it("tells the farm's customers calmly that it's closed, keeping nothing from them but the portal", async () => {
    getCurrentUser.mockResolvedValue({ role: "customer", businessId: "b1" });
    loadSettings.mockResolvedValue({ appName: "", businessName: "Green Acres" });
    loadEntitlements.mockResolvedValueOnce({ features: CORE_FEATURES });
    const closed = (await PortalOpen({ children: "invoices" })) as React.ReactElement<{ children: React.ReactNode[] }>;
    expect(JSON.stringify(closed.props.children)).toContain("The customer portal is closed for now");
    expect(JSON.stringify(closed.props.children)).toContain("Green Acres");
  });

  it("is open when the plan includes contracts, and never in anyone else's way", async () => {
    getCurrentUser.mockResolvedValue({ role: "customer", businessId: "b1" });
    expect(await PortalOpen({ children: "invoices" })).toBe("invoices");
    getCurrentUser.mockResolvedValue(null);
    expect(await PortalOpen({ children: "sign in" })).toBe("sign in");
  });
});
