// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeOf, Dashboard, formatMetric } from "./dashboard";
import { ConsoleProvider } from "../../_components/console-context";
import type { Metric, MetricKey, VisibleMetrics } from "@/lib/admin/metrics";
import type { AdminRole } from "@/lib/admin/permissions";

vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
afterEach(cleanup);

const series = (values: number[]) => values.map((value, i) => ({ from: `2026-12-1${i}`, to: `2026-12-1${i}`, value }));
const metric = (key: MetricKey, value: number, previous: number, detail?: Record<string, number>): Metric => ({
  key,
  value,
  previous,
  series: series([previous, value]),
  detail,
});

const DATA: VisibleMetrics = {
  money: true,
  from: "2026-11-17",
  to: "2026-12-16",
  previous: { from: "2026-10-18", to: "2026-11-16" },
  step: "day",
  metrics: {
    mrr: metric("mrr", 9_500_000, 4_500_000),
    arr: metric("arr", 114_000_000, 54_000_000),
    paying: metric("paying", 3, 2),
    trials: metric("trials", 0, 1),
    held: metric("held", 9_800_000, 0),
    ours: metric("ours", -250_000, 0, { platform: 9_550_000 }),
    trialToPaid: metric("trialToPaid", 50, 0, { ended: 2, converted: 1 }),
    churn: metric("churn", 1, 0, { rate: 50, payingAtStart: 2 }),
    failedPayments: metric("failedPayments", 1, 1, { amountKobo: 2_000_000 }),
    signUps: metric("signUps", 2, 0),
    vat: metric("vat", 562_500, 187_500),
    charges: metric("charges", 50_000, 0),
  },
  byPlan: [
    { plan: "Growth", mrrKobo: 5_000_000, businesses: 1 },
    { plan: "Starter", mrrKobo: 4_500_000, businesses: 2 },
  ],
  attention: { pastDue: 1, trialsEnding: 2 },
  mode: "test",
  asOf: "2026-12-16T10:00:00Z",
};

const show = (role: AdminRole = "super_admin", metricKey: MetricKey = "mrr", data = DATA) =>
  render(
    <ConsoleProvider role={role}>
      <Dashboard data={data} metric={metricKey} query={{ period: "last-30" }} comparedTo="vs the 30 days before" />
    </ConsoleProvider>,
  );
const card = (name: RegExp) => screen.getByRole("link", { name });

describe("the console's dashboard (plan step 7.1)", () => {
  it("shows the twelve numbers in three rows, each with its change and a link to its trend", () => {
    show();
    for (const [section, labels] of [
      ["Revenue", ["Monthly revenue", "Yearly run rate", "Paying businesses", "VAT collected"]],
      ["Growth", ["New sign-ups", "Trials", "Trial to paid", "Churn"]],
      ["Money", ["Failed payments", "Held for businesses", "Fowlex's own money", "Charges earned"]],
    ] as const) {
      const region = within(screen.getByRole("region", { name: section }));
      for (const label of labels) expect(region.getByText(label)).toBeTruthy();
    }
    const mrr = card(/^Monthly revenue: ₦95,000\.00/);
    expect(mrr.getAttribute("aria-current")).toBe("true");
    expect(within(mrr).getByText("₦95K")).toBeTruthy();
    // Up 111.1% against the 30 days before, in green.
    expect(within(mrr).getByText("111.1%").className).toMatch(/success/);
    expect(mrr.getAttribute("href")).toBe("/?period=last-30");
    expect(card(/^Churn/).getAttribute("href")).toBe("/?period=last-30&metric=churn");
    // Churn going up is bad news; its rate and the trials behind the conversion are said.
    expect(
      within(card(/^Churn/))
        .getAllByText("1")
        .some((el) => /danger/.test(el.className)),
    ).toBe(true);
    expect(within(card(/^Churn/)).getByText(/50% of paying/)).toBeTruthy();
    expect(within(card(/^Trial to paid/)).getByText(/1 of 2 trials/)).toBeTruthy();
    expect(within(card(/^Trial to paid/)).getByText("50 pts")).toBeTruthy();
    // A loss is shown as it is, beside the Paystack balance.
    expect(within(card(/^Fowlex's own money/)).getByText(/-₦2\.5K|−₦2\.5K|₦-2\.5K/)).toBeTruthy();
    expect(within(card(/^Fowlex's own money/)).getByText(/Paystack ₦95\.5K/)).toBeTruthy();
  });

  it("draws the chosen number's trend large, with its definition and a table to read it by", () => {
    show("super_admin", "signUps");
    const panel = within(screen.getByRole("region", { name: "New sign-ups, by day" }));
    expect(panel.getByText("Businesses made in the period.")).toBeTruthy();
    expect(panel.getByText("0 in the 30 days before")).toBeTruthy();
    expect(card(/^New sign-ups/).getAttribute("aria-current")).toBe("true");
    cleanup();
    // A number read at a moment is compared with the day the period before ended.
    show("super_admin", "held");
    expect(screen.getByText("₦0.00 on 16 Nov")).toBeTruthy();
    expect(card(/^Monthly revenue/).getAttribute("aria-current")).toBeNull();
  });

  it("shows monthly revenue by plan, and says so calmly when nobody pays yet", () => {
    show();
    const plans = within(screen.getByRole("region", { name: /Monthly revenue by plan/ }));
    expect(plans.getByText("Growth (1)")).toBeTruthy();
    expect(plans.getByText("Starter (2)")).toBeTruthy();
    cleanup();
    show("super_admin", "mrr", { ...DATA, byPlan: [] });
    expect(screen.getByText(/No paying subscriptions yet/)).toBeTruthy();
  });

  it("points at what needs a look, each a link to the list it counts, for a role that can open it", () => {
    show("billing");
    const strip = within(screen.getByRole("region", { name: "Needs a look" }));
    // Past due opens the Businesses view of the same past due (grace included).
    expect(strip.getByRole("link", { name: "1 past due" }).getAttribute("href")).toBe("/businesses?view=past_due");
    expect(strip.getByRole("link", { name: "2 trials ending this week" }).getAttribute("href")).toBe(
      "/subscriptions?view=trial_ending",
    );
    cleanup();
    // Support reads businesses (a link) but not subscriptions (plain words).
    show("support");
    const plain = within(screen.getByRole("region", { name: "Needs a look" }));
    expect(plain.getByRole("link", { name: "1 past due" })).toBeTruthy();
    expect(plain.queryByRole("link", { name: /trials/ })).toBeNull();
    expect(plain.getByText("2 trials ending this week")).toBeTruthy();
    cleanup();
    show("support", "mrr", { ...DATA, attention: { pastDue: 0, trialsEnding: 1 } });
    expect(screen.getByText("1 trial ending this week")).toBeTruthy();
    cleanup();
    show("support", "mrr", { ...DATA, attention: { pastDue: 0, trialsEnding: 0 } });
    expect(screen.queryByRole("region", { name: "Needs a look" })).toBeNull();
  });

  it("explains how each number is worked out, and which money it shows", () => {
    show();
    fireEvent.click(screen.getByText("How these numbers are worked out"));
    expect(screen.getByText(/this console shows test money/)).toBeTruthy();
    const details = within(screen.getByText("How these numbers are worked out").closest("details")!);
    expect(details.getByText(/after deals, before VAT; yearly ÷ 12/)).toBeTruthy();
    cleanup();
    show("super_admin", "mrr", { ...DATA, mode: "live" });
    expect(screen.getByText(/this console shows live money/)).toBeTruthy();
  });
});

describe("the dashboard for a role that can't see money", () => {
  /** What the server sends support: no revenue or money (metricsFor). */
  const SUPPORT: VisibleMetrics = {
    ...DATA,
    money: false,
    byPlan: [],
    metrics: {
      trials: DATA.metrics.trials,
      trialToPaid: DATA.metrics.trialToPaid,
      churn: DATA.metrics.churn,
      signUps: DATA.metrics.signUps,
    },
  };

  it("shows growth and what needs a look, opens on sign-ups, and has no money anywhere", () => {
    show("support", "mrr", SUPPORT);
    expect(screen.getByRole("region", { name: "Growth" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Revenue" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Money" })).toBeNull();
    expect(screen.queryByRole("region", { name: /Monthly revenue by plan/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Needs a look" })).toBeTruthy();
    // Asked for monthly revenue, it shows sign-ups: the first number it may see.
    expect(screen.getByRole("region", { name: "New sign-ups, by day" })).toBeTruthy();
    expect(card(/^New sign-ups/).getAttribute("href")).toBe("/?period=last-30");
    expect(screen.queryByText(/₦/)).toBeNull();
    fireEvent.click(screen.getByText("How these numbers are worked out"));
    expect(screen.queryByText("Monthly revenue")).toBeNull();
  });

  it("lays the cards out two to a row on a phone, in their compact form", () => {
    show();
    const grid = screen.getByRole("region", { name: "Growth" }).querySelector(".grid")!;
    expect(grid.className).toMatch(/grid-cols-2/);
    expect(card(/^Churn/).className).toMatch(/max-sm:p-3\.5/);
  });
});

describe("how the dashboard words a number", () => {
  it("formats money, counts and rates", () => {
    expect(formatMetric(9_500_000, "money")).toBe("₦95,000.00");
    expect(formatMetric(9_500_000, "money", true)).toBe("₦95K");
    expect(formatMetric(1234, "count")).toBe("1,234");
    expect(formatMetric(66.66, "percent")).toBe("66.7%");
  });

  it("says how it moved: a share, points for a rate, a count for small numbers", () => {
    expect(changeOf({ value: 150, previous: 100 }, "money")).toEqual({ direction: "up", value: "50%" });
    expect(changeOf({ value: 50, previous: 100 }, "money")).toEqual({ direction: "down", value: "50%" });
    expect(changeOf({ value: 100, previous: 100 }, "money")).toEqual({ direction: "flat", value: "0%" });
    expect(changeOf({ value: 100, previous: 0 }, "money")).toEqual({ direction: "up", value: "new" });
    expect(changeOf({ value: 0, previous: 0 }, "money")).toEqual({ direction: "flat", value: "0%" });
    expect(changeOf({ value: 40, previous: 55 }, "percent")).toEqual({ direction: "down", value: "15 pts" });
    expect(changeOf({ value: 3, previous: 5 }, "count")).toEqual({ direction: "down", value: "2" });
    expect(changeOf({ value: 30, previous: 20 }, "count")).toEqual({ direction: "up", value: "50%" });
  });
});
