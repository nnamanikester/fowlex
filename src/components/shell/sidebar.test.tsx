// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Sidebar } from "./sidebar";
import { CORE_FEATURES, type FeatureKey } from "@/lib/plans/features";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("./shell-context", () => ({ useShell: () => ({ openPalette: vi.fn() }), useModKey: () => "⌘" }));
vi.mock("./account-menu", () => ({ AccountMenu: () => null }));
vi.mock("./batch-switcher", () => ({ BatchSwitcher: () => null }));
vi.mock("./farm-switcher", () => ({ FarmSwitcher: () => null }));

afterEach(cleanup);
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderWith = (features?: FeatureKey[], paused?: FeatureKey[]) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      batches={[]}
      features={features}
      paused={paused}
    >
      <Sidebar />
    </WorkspaceProvider>,
  );

describe("the sidebar on a plan", () => {
  it("keeps pages the plan doesn't include, each with a small lock and said so", () => {
    renderWith(CORE_FEATURES);
    const payroll = screen.getByRole("link", { name: "Payroll, not in your plan" });
    expect(payroll.getAttribute("href")).toBe("/payroll");
    expect(screen.getByRole("link", { name: "Hatchery, not in your plan" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Contracts, not in your plan" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Forecasts, not in your plan" })).toBeTruthy();
    // The farm has no Paystack balance page any more: Fowlex's Paystack is the console's Treasury.
    expect(screen.queryByRole("link", { name: /Paystack balance/ })).toBeNull();
    // Core pages are never locked.
    expect(screen.queryByRole("link", { name: /Invoices, not in your plan/ })).toBeNull();
  });

  it("says a page Fowlex paused is paused, not missing from the plan", () => {
    renderWith(CORE_FEATURES.concat(["contracts"]), ["payroll"]);
    expect(screen.getByRole("link", { name: "Payroll, paused by Fowlex" }).getAttribute("href")).toBe("/payroll");
    expect(screen.getByRole("link", { name: "Hatchery, not in your plan" })).toBeTruthy();
  });

  it("locks nothing when the plan includes everything", () => {
    renderWith();
    expect(screen.queryByRole("link", { name: /not in your plan/ })).toBeNull();
  });
});
