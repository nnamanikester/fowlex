// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FeatureUsage } from "./feature-usage";

afterEach(cleanup);

describe("Feature usage in the console", () => {
  it("shows how many businesses used each feature in the last 30 days, and nothing but counts", () => {
    render(
      <FeatureUsage
        usage={{
          from: "2026-11-21",
          to: "2026-12-20",
          areas: [
            { area: "invoices", label: "Invoices", feature: "invoices", businesses: 12, uses: 340 },
            { area: "payroll", label: "Payroll and people", feature: "payroll", businesses: 1, uses: 1 },
            { area: "help", label: "Help centre", feature: null, businesses: 0, uses: 0 },
          ],
        }}
      />,
    );
    const panel = screen.getByRole("region", { name: "Feature usage" });
    expect(within(panel).getByText("21 Nov to 20 Dec")).toBeTruthy();
    const rows = within(panel).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "InvoicesInvoices12 businesses · 340 uses",
      "Payroll and peoplePayroll1 business · 1 use",
      "Help centre0 businesses · 0 uses",
    ]);
  });
});
