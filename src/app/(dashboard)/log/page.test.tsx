import { beforeEach, describe, expect, it, vi } from "vitest";

import LogPage from "./page";
import { slowly, streamPage } from "@/test/stream";

const user = { role: "staff", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/farms/service", () => ({ pageFarm: async (u: unknown) => ({ user: u, farms: null }) }));
vi.mock("@/components/on-farm", () => ({ OnFarm: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/farm-choice", () => ({ FarmTabs: () => null }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
const data = vi.hoisted(() => ({
  requestToday: async () => "2026-12-21",
  loadBatches: vi.fn(),
  loadLogs: vi.fn(),
  loadHealth: vi.fn(),
  loadItems: vi.fn(),
}));
vi.mock("@/lib/page-data", () => data);
vi.mock("@/lib/hatchery/settings", () => ({ listSettings: async () => [] }));
// What reaches the form: the batches at once, the rest as promises it fills in from.
const sent = vi.hoisted(() => ({ later: null as null | Record<string, Promise<unknown>> }));
vi.mock("./_components/log-screens", () => ({
  LogScreens: ({ batches, later }: { batches: { code: string }[]; later: Record<string, Promise<unknown>> }) => {
    sent.later = later;
    return <form aria-label="Daily log">{`Log ${batches.map((b) => b.code)}`}</form>;
  },
}));

beforeEach(() => {
  data.loadBatches.mockResolvedValue([
    { id: "a", code: "B-2026-05", phase: "active" },
    { id: "z", code: "B-2025-09", phase: "closed" },
  ]);
  data.loadLogs.mockResolvedValue([
    { batchId: "a", date: "2026-12-20", endDate: null, feedSource: "kg", bagLeft: null },
  ]);
  data.loadHealth.mockResolvedValue([]);
  data.loadItems.mockResolvedValue([
    { id: "i1", name: "Grower mash", category: "feed", unit: "bag", unitKg: 25, onHand: 9, logDaily: true },
    { id: "i2", name: "Gumboro", category: "vaccine", unit: "vial", onHand: 3 },
  ]);
});

describe("the daily log, part by part (17.4)", () => {
  it("shows the form with the batches while a slow health record is still on its way", async () => {
    let healthLanded = false;
    data.loadHealth.mockImplementation(() =>
      slowly([], 80).then((v) => {
        healthLanded = true;
        return v;
      }),
    );
    const { html } = await streamPage(<LogPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    // Growing batches only, and the page didn't wait for the health record.
    expect(html).toContain("Log B-2026-05");
    expect(html).not.toContain("B-2025-09");
    expect(healthLanded).toBe(false);
    await expect(sent.later!.health).resolves.toEqual([]);
  });

  it("sends yesterday's logs and the stock, reading the stock once", async () => {
    await streamPage(<LogPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    await expect(sent.later!.logs).resolves.toEqual({
      recent: [expect.objectContaining({ date: "2026-12-20" })],
      marks: [],
      logged: [{ batchId: "a", date: "2026-12-20", endDate: null }],
    });
    const stock = (await sent.later!.stock) as { feeds: { name: string }[]; stock: { name: string }[] };
    expect(stock.feeds.map((f) => f.name)).toEqual(["Grower mash"]);
    expect(stock.stock.map((s) => s.name)).toEqual(["Gumboro"]);
    expect(data.loadItems).toHaveBeenCalledTimes(1);
  });
});
