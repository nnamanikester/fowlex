// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { YourPlan } from "./your-plan";
import { CORE_FEATURES, FEATURE_KEYS, UNLIMITED } from "@/lib/plans/features";

afterEach(cleanup);

describe("your plan", () => {
  it("names the plan and its price, marks what's in it, shows extras as included, and the limits", () => {
    render(
      <YourPlan
        plan={{ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, description: "One farm." }}
        features={[...CORE_FEATURES, "payroll"]}
        extras={["payroll"]}
        limits={{ farms: 1, team: 5, houses: 10, active_batches: null }}
      />,
    );
    const plan = screen.getByRole("region", { name: "Your plan" });
    expect(within(plan).getByRole("heading", { name: "Your plan: Starter" })).toBeTruthy();
    expect(within(plan).getByText(/₦25,000\.00 a month, or ₦250,000\.00 a year/)).toBeTruthy();
    // Payroll was added for this business: included, and marked so.
    const payroll = within(plan).getByText("Payroll").closest("li")!;
    expect(within(payroll).getByText(": included")).toBeTruthy();
    expect(within(payroll).getByText("Included")).toBeTruthy();
    expect(within(within(plan).getByText("Hatchery").closest("li")!).getByText(": not in your plan")).toBeTruthy();
    const limits = screen.getByRole("region", { name: "Limits" });
    expect(within(limits).getByText("Farms").nextSibling?.textContent).toBe("1");
    expect(within(limits).getByText("Active batches").nextSibling?.textContent).toBe("Unlimited");
  });

  it("says everything is open when there's no plan, and leaves the price off a plan priced by deal", () => {
    const { rerender } = render(<YourPlan plan={null} features={FEATURE_KEYS} extras={[]} limits={UNLIMITED} />);
    expect(screen.getByText("Everything Fowlex does is open to you.")).toBeTruthy();
    rerender(
      <YourPlan
        plan={{ name: "Enterprise", monthlyKobo: 0, yearlyKobo: 0, description: "By arrangement." }}
        features={FEATURE_KEYS}
        extras={[]}
        limits={UNLIMITED}
      />,
    );
    expect(screen.getByText("By arrangement.")).toBeTruthy();
    expect(screen.queryByText(/a month/)).toBeNull();
  });
});
