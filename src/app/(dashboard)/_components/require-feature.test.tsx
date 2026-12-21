// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeatureGate } from "./require-feature";
import { CORE_FEATURES } from "@/lib/plans/features";

const requireUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/current-user", () => ({ requireUser }));
const loadEntitlements = vi.hoisted(() => vi.fn());
vi.mock("@/lib/page-data", () => ({ loadEntitlements }));

afterEach(cleanup);

const STARTER = { features: CORE_FEATURES };
const GROWTH = { features: [...CORE_FEATURES, "payroll"] };

describe("a page for a feature", () => {
  it("on Starter, the payroll page is the calm upgrade sheet: what payroll does, and See plans", async () => {
    requireUser.mockResolvedValue({ role: "owner", businessId: "b1" });
    loadEntitlements.mockResolvedValue(STARTER);
    render(await FeatureGate({ feature: "payroll", children: <p>This month&apos;s pay</p> }));
    expect(screen.getByRole("heading", { level: 1, name: "Payroll" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Payroll isn't in your plan" })).toBeTruthy();
    expect(screen.getByText("Monthly pay worked out and paid, with advances and attendance.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See plans" }).getAttribute("href")).toBe(
      "/settings/billing?feature=payroll",
    );
    expect(screen.queryByText("This month's pay")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(loadEntitlements).toHaveBeenCalledWith("b1");
  });

  it("on Growth, the page itself", async () => {
    requireUser.mockResolvedValue({ role: "owner", businessId: "b1" });
    loadEntitlements.mockResolvedValue(GROWTH);
    render(await FeatureGate({ feature: "payroll", children: <p>This month&apos;s pay</p> }));
    expect(screen.getByText("This month's pay")).toBeTruthy();
    expect(screen.queryByText(/isn't in your plan/)).toBeNull();
  });

  it("paused by Fowlex: the calm paused panel, with no way to plans (upgrading wouldn't help)", async () => {
    requireUser.mockResolvedValue({ role: "owner", businessId: "b1" });
    // Growth includes payroll, but Fowlex has paused it for every business.
    loadEntitlements.mockResolvedValue({ features: CORE_FEATURES, paused: ["payroll"] });
    render(await FeatureGate({ feature: "payroll", children: <p>This month&apos;s pay</p> }));
    expect(screen.getByRole("heading", { level: 1, name: "Payroll" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Paused by Fowlex for now" })).toBeTruthy();
    expect(screen.getByText("Payroll is paused for every business for a while. Your records are safe.")).toBeTruthy();
    expect(screen.queryByText(/isn't in your plan/)).toBeNull();
    expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
    expect(screen.queryByText("This month's pay")).toBeNull();
  });

  it("paused, a page that still lets a business at its own shows that instead (the wallet); a plan without it is still locked", async () => {
    requireUser.mockResolvedValue({ role: "owner", businessId: "b1" });
    loadEntitlements.mockResolvedValue({ features: CORE_FEATURES, paused: ["online_payments"] });
    render(
      await FeatureGate({
        feature: "online_payments",
        whilePaused: <p>Withdraw what&apos;s yours</p>,
        children: <p>Top up</p>,
      }),
    );
    expect(screen.getByText("Withdraw what's yours")).toBeTruthy();
    expect(screen.queryByText("Top up")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Paused by Fowlex for now" })).toBeNull();
    cleanup();
    loadEntitlements.mockResolvedValue({ features: CORE_FEATURES, paused: [] });
    render(
      await FeatureGate({ feature: "online_payments", whilePaused: <p>Withdraw what&apos;s yours</p>, children: null }),
    );
    expect(screen.queryByText("Withdraw what's yours")).toBeNull();
    expect(screen.getByRole("link", { name: "See plans" })).toBeTruthy();
  });

  it("tells someone who can't change the plan to ask an owner, with no button", async () => {
    requireUser.mockResolvedValue({ role: "manager", businessId: "b1" });
    loadEntitlements.mockResolvedValue(STARTER);
    render(await FeatureGate({ feature: "hatchery", children: null }));
    expect(screen.getByText("Ask an owner of the business to move to a plan that includes it.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
  });
});
