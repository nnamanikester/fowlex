// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InventoryAnalyticsView } from "./inventory-analytics";
import { periodRange } from "@/lib/analytics/period";
import type { FeedItem, InventoryAnalytics } from "@/lib/inventory/analytics";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams("view=analytics"),
}));
afterEach(cleanup);

const TODAY = "2026-11-30";
const feed = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: "f1",
  name: "Finisher feed",
  unit: "bag",
  onHand: 26,
  kg: 650,
  leftKg: 450,
  dailyKg: 50,
  daysLeft: 9,
  lastCount: "2026-11-26",
  about: true,
  ...over,
});
const data = (over: Partial<InventoryAnalytics> = {}): InventoryAnalytics => ({
  valueKobo: 0,
  startValueKobo: 0,
  values: [],
  feedKg: 650,
  leftKg: 450,
  dailyKg: 50,
  daysLeft: 9,
  about: true,
  lastCount: "2026-11-26",
  feeds: [feed()],
  usage: [],
  reorder: [],
  feedCost: [],
  ...over,
});

describe("the store's feed figures", () => {
  it("say the days left are about, from the last count, and when each feed was counted", () => {
    render(<InventoryAnalyticsView data={data()} period={periodRange("month", TODAY)} money={false} />);
    expect(screen.getByText("About, at 50 kg a day, from the count on 26 Nov")).toBeTruthy();
    expect(screen.getByText(/about 450 kg left · 50 kg a day, counted 26 Nov/)).toBeTruthy();
    expect(screen.getByText("About 450 kg")).toBeTruthy();
    expect(screen.getByText("650 kg at the count on 26 Nov")).toBeTruthy();
  });

  it("before any count, say it's about the birds' intake; logged feed keeps the week's pace", () => {
    render(
      <InventoryAnalyticsView
        data={data({ lastCount: null, feeds: [feed({ lastCount: null, about: false, dailyKg: 0, daysLeft: null })] })}
        period={periodRange("month", TODAY)}
        money={false}
      />,
    );
    expect(screen.getByText("About, at 50 kg a day for the birds' age, until the store is counted")).toBeTruthy();
    cleanup();
    render(
      <InventoryAnalyticsView
        data={data({ about: false, lastCount: null, feeds: [feed({ lastCount: null, about: false })] })}
        period={periodRange("month", TODAY)}
        money={false}
      />,
    );
    expect(screen.getByText("At 50 kg a day, the last 7 days")).toBeTruthy();
  });
});
