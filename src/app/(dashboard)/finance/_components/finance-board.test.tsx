// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { FinanceBoard } from "./finance-board";
import { ReportsBoard } from "../../reports/_components/reports-board";
import { ReportView } from "../../reports/_components/report-view";
import { periodRange } from "@/lib/analytics/period";
import type { FinanceAnalytics } from "@/lib/finance/analytics";
import { pnl } from "@/lib/finance/pnl";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/finance",
  useSearchParams: () => new URLSearchParams(),
}));

beforeAll(() => {
  // Charts size themselves to their box.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const TODAY = "2026-11-28";
const zero = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
const data = (farmId: string | null): FinanceAnalytics => ({
  period: periodRange("month", TODAY),
  farmId,
  pnl: pnl(35_000_000, 500_000, 1_000_000),
  previousPnl: pnl(0, 0, 0),
  months: [{ month: "2026-11", ...pnl(35_000_000, 500_000, 1_000_000) }],
  cash: [{ month: "2026-11", inKobo: 60_000_000, outKobo: 15_000_000, netKobo: 45_000_000 }],
  cashTotals: { inKobo: 60_000_000, outKobo: 15_000_000 },
  previousCash: { inKobo: 0, outKobo: 0 },
  costs: [],
  book: null,
  receivables: { bands: zero, totalKobo: 0 },
  payables: { bands: zero, totalKobo: 0 },
  cashAhead: { points: [], method: null, lowConfidence: false },
});

describe("Finance with a farm in view", () => {
  it("says profit is the farm's and money in, out and owed is the whole business's", () => {
    render(<FinanceBoard data={data("f2")} farmName="South site" />);
    expect(screen.getByText(/Profit, costs and where the money goes are South site's/)).toBeTruthy();
    expect(
      screen.getByText(/Money in and out, the Paystack balance and money owed are the whole business's\./),
    ).toBeTruthy();
    expect(screen.getByText("Whole business: what customers paid")).toBeTruthy();
    expect(screen.getByText("Whole business: ₦0.00 unpaid on invoices, by days past due.")).toBeTruthy();
  });

  it("says nothing more on the whole business", () => {
    render(<FinanceBoard data={data(null)} />);
    expect(screen.queryByText(/whole business's/)).toBeNull();
    expect(screen.getByText("What customers paid")).toBeTruthy();
  });
});

describe("Reports name whose they are", () => {
  it("a report's title says the farm, or All farms", () => {
    render(
      <ReportView
        table={{
          kind: "expenses",
          title: "Expenses by category",
          period: "1 Nov – 30 Nov 2026",
          farm: "South site",
          columns: [
            { header: "Category", kind: "text" },
            { header: "Spent", kind: "money" },
          ],
          rows: [["Labour", 500_000]],
          total: ["Total", 500_000],
          filename: "x",
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Expenses by category · South site" })).toBeTruthy();
    expect(screen.getByText("1 Nov – 30 Nov 2026")).toBeTruthy();
  });

  it("profit and loss by month names the farm", () => {
    render(
      <ReportsBoard
        by="month"
        basis="accrual"
        farm="All farms"
        scope="Nov 2026"
        total={pnl(0, 0, 0)}
        months={[]}
        batches={[]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Profit and loss by month · All farms" })).toBeTruthy();
  });
});
