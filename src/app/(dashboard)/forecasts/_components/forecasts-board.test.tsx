// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ForecastsBoard } from "./forecasts-board";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/forecasts",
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

const empty = { method: null, lowConfidence: false, points: [] };
const board = (
  accuracy: Parameters<typeof ForecastsBoard>[0]["accuracy"],
  measure: "revenue" | "profit" = "revenue",
  farm?: string,
) =>
  render(
    <ForecastsBoard
      farm={farm}
      measure={measure}
      ahead={6}
      current="2026-12"
      forecast={{ history: [], months: [], revenue: empty, costs: empty, profit: empty }}
      projections={{ batches: [], price: null, feedKoboPerKg: null, sharedKoboPerDay: 0 }}
      costs={[]}
      accuracy={accuracy}
    />,
  );

const row = (month: string, forecastKobo: number, actualKobo: number, inRange: boolean, errorPct: number | null) => ({
  month,
  forecastKobo,
  lowKobo: forecastKobo - 100_000_00,
  highKobo: forecastKobo + 100_000_00,
  actualKobo,
  errorPct,
  inRange,
});

describe("How the forecast did", () => {
  it("says there's nothing to check before a saved month is over", () => {
    board({ income: [], profit: [] });
    expect(screen.getByText("Nothing to check yet")).toBeTruthy();
  });

  it("checks the last month and counts the months inside the range", () => {
    board({
      income: [
        row("2026-10", 400_000_000, 390_000_000, true, 2.6),
        row("2026-11", 500_000_000, 450_000_000, false, 11.1),
      ],
      profit: [],
    });
    expect(screen.getByText(/1 of 2 months came in inside the likely range/)).toBeTruthy();
    expect(
      screen.getByText((_, el) =>
        /^In Nov 2026, income came in at ₦4,500,000\.00 against a forecast of ₦5,000,000\.00, 11\.1% lower than forecast, outside its likely range\.$/.test(
          el?.textContent ?? "",
        ),
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Income: the forecast on each month's 1st, and what happened" }),
    ).toBeTruthy();
  });

  it("follows the measure to profit, and reads a month that came in higher, or with nothing to compare", () => {
    board(
      {
        income: [],
        profit: [row("2026-11", 100_000_000, 120_000_000, true, -16.7)],
      },
      "profit",
    );
    expect(screen.getByText(/1 of 1 month came in/)).toBeTruthy();
    expect(
      screen.getByText(
        (_, el) => el?.tagName === "P" && /16\.7% higher than forecast, inside/.test(el.textContent ?? ""),
      ),
    ).toBeTruthy();
  });

  it("leaves the gap out when the forecast was spot on", () => {
    board({ income: [row("2026-11", 0, 0, true, null)], profit: [] });
    expect(
      screen.getByText((_, el) => el?.tagName === "P" && /forecast of ₦0\.00, inside/.test(el.textContent ?? "")),
    ).toBeTruthy();
  });

  it("says whose forecast it is: one farm's, or every farm's together", () => {
    board({ income: [], profit: [] }, "revenue", "South site");
    expect(
      screen.getByText(
        (_, el) => el?.tagName === "P" && /^Forecasts for South site, with its share/.test(el.textContent ?? ""),
      ),
    ).toBeTruthy();
    cleanup();
    board({ income: [], profit: [] }, "revenue", "All farms");
    expect(
      screen.getByText(
        (_, el) => el?.tagName === "P" && el.textContent === "Forecasts for All farms, every farm together.",
      ),
    ).toBeTruthy();
  });
});
