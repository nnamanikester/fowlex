// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { FinanceOnPhone, WalletCardOnPhone } from "./finance-on-phone";
import { ForecastsOnPhone } from "../../forecasts/_components/forecasts-on-phone";
import { WhatIfOnPhone } from "../../forecasts/what-if/_components/what-if-on-phone";
import { ReportOnPhone } from "../../reports/_components/reports-on-phone";
import { WalletFiguresOnPhone } from "../../wallet/_components/wallet-on-phone";
import { DownloadLink } from "@/components/offline/download-link";
import { periodRange } from "@/lib/analytics/period";
import type { FinanceAnalytics } from "@/lib/finance/analytics";
import { pnl } from "@/lib/finance/pnl";
import { TYPICAL } from "@/lib/forecast/baseline";
import type { PlanInput } from "@/lib/forecast/planner";
import { setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import type { ReportTable } from "@/lib/reports/table";
import type { WalletOverview } from "@/lib/wallets/statement";
import { newPhone } from "@/test/outbox";

/*
 * Money pages, reports and forecasts with no signal (18.11): each opens from what this phone last
 * saw, saying when; the what-if answers on the phone; downloads say they need a signal.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/finance",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/charts", async (real) => ({
  ...(await real<object>()),
  TrendChart: () => null,
}));

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const TODAY = "2026-11-28";
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const morning = () => {
  const d = new Date();
  d.setHours(9, 14, 0, 0);
  return d.toISOString();
};
/** When a page kept on the phone was drawn: before what this phone saw since. */
const OLD = "2026-01-01T00:00:00.000Z";
const zero = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
const FINANCE: FinanceAnalytics = {
  period: periodRange("month", TODAY),
  farmId: null,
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
};
const REPORT: ReportTable = {
  kind: "sales",
  title: "Sales",
  period: "2026",
  farm: "All farms",
  columns: [
    { header: "Customer", kind: "text" },
    { header: "Sold", kind: "money" },
  ],
  rows: [["The Grill", 12_000_000]],
  total: null,
  filename: "sales-2026",
} as ReportTable;
const WALLET: WalletOverview = {
  currency: "NGN",
  mode: "test",
  balance: 5_000_000,
  held: 0,
  available: 5_000_000,
  monthIn: 7_000_000,
  monthOut: 2_000_000,
} as WalletOverview;
const MONTHS = Array.from({ length: 24 }, (_, i) => `2027-${String((i % 12) + 1).padStart(2, "0")}`);
const BASELINE = {
  input: TYPICAL,
  sources: Object.fromEntries(Object.keys(TYPICAL).map((k) => [k, "typical"])) as Record<keyof PlanInput, "typical">,
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("money pages with no signal", () => {
  it("Finance opens from what this phone last saw, saying when", async () => {
    const period = { from: FINANCE.period.from, to: FINANCE.period.to };
    await keepSnapshot(
      { farm: null, part: "finance.board", args: period },
      { data: FINANCE, asked: null, farmName: null },
      { takenAt: morning() },
    );
    await keepSnapshot(
      { part: "finance.wallet" },
      { currency: "NGN", mode: "test", balance: 5_000_000, held: 0, available: 5_000_000 },
      { takenAt: morning() },
    );
    setOnline(false);
    render(
      <>
        <WalletCardOnPhone wallet={undefined as never} at="" />
        {/* The page kept on the phone is older than what was seen since. */}
        <FinanceOnPhone farm={null} at={OLD} period={period} data={FINANCE} asked={null} farmName={null} />
      </>,
    );
    // The wallet card and the board, each from what was kept.
    expect((await screen.findAllByText("₦50,000.00")).length).toBeGreaterThan(0);
    expect(await screen.findAllByText("As of 09:14")).toHaveLength(2);
  });

  it("a report seen before opens offline with when it was seen", async () => {
    const asked = { report: "sales", by: "month", basis: "accrual", from: "2026-01-01", to: "2026-12-31" };
    await keepSnapshot({ farm: "farm-1", part: "reports.table", args: asked }, REPORT, { takenAt: morning() });
    setOnline(false);
    render(<ReportOnPhone farm="farm-1" at="" asked={asked} table={undefined as never} />);
    expect(await screen.findByText("The Grill")).toBeTruthy();
    expect(screen.getByText("As of 09:14")).toBeTruthy();
  });

  it("the forecasts open offline with when they were seen", async () => {
    const empty = { method: null, lowConfidence: false, points: [] };
    const board = {
      farm: "All farms",
      measure: "revenue" as const,
      ahead: 6,
      current: "2026-12",
      forecast: { history: [], months: [], revenue: empty, costs: empty, profit: empty },
      projections: { batches: [], price: null, feedKoboPerKg: null, sharedKoboPerDay: 0 },
      costs: [],
      accuracy: { income: [], profit: [] },
    };
    await keepSnapshot({ farm: null, part: "forecasts.board", args: { measure: "revenue", ahead: 6 } }, board, {
      takenAt: morning(),
    });
    setOnline(false);
    render(<ForecastsOnPhone farmKey={null} at={OLD} {...(board as Omit<React.ComponentProps<typeof ForecastsOnPhone>, "farmKey" | "at">)} />);
    expect(await screen.findByText("As of 09:14")).toBeTruthy();
    expect(screen.getByText("Nothing to check yet")).toBeTruthy();
  });

  it("the what-if answers on the phone from the numbers it kept", async () => {
    await keepSnapshot(
      { farm: "farm-1", part: "forecasts.what-if" },
      { baseline: BASELINE, scenarios: { rows: [], total: 0, page: 1, size: 12 }, startKobo: 0, months: MONTHS },
      { takenAt: morning() },
    );
    setOnline(false);
    render(
      <WhatIfOnPhone
        farm="farm-1"
        at={OLD}
        baseline={BASELINE}
        scenarios={{ rows: [], total: 0, page: 1, size: 12 }}
        startKobo={0}
        months={MONTHS}
      />,
    );
    expect(await screen.findByText("As things are")).toBeTruthy();
    const slider = screen.getAllByRole("slider")[0] as HTMLInputElement;
    fireEvent.change(slider, { target: { value: String(Number(slider.value) + Number(slider.step || 1) * 10) } });
    expect(screen.getByText(/than now$/)).toBeTruthy();
  });

  it("the wallet's figures open offline with when they were seen", async () => {
    await keepSnapshot({ part: "wallet.figures" }, WALLET, { takenAt: morning() });
    setOnline(false);
    render(<WalletFiguresOnPhone wallet={undefined as never} at="" />);
    expect(await screen.findByText("₦20,000.00")).toBeTruthy();
    expect(screen.getByText("As of 09:14")).toBeTruthy();
  });
});

describe("downloads", () => {
  it("are a plain link with a signal, and calmly disabled without one, saying why", () => {
    const view = () => (
      <DownloadLink href="/api/reports/sales?format=pdf" label="Download PDF">
        PDF
      </DownloadLink>
    );
    const { rerender } = render(view());
    expect(screen.getByRole("link", { name: "Download PDF" }).getAttribute("href")).toBe(
      "/api/reports/sales?format=pdf",
    );
    act(() => setOnline(false));
    rerender(view());
    expect(screen.queryByRole("link")).toBeNull();
    const button = screen.getByRole("button", { name: "Download PDF" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Needs a signal. Fowlex makes the file, so it downloads with a signal.",
    );
  });
});
