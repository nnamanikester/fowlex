import { beforeEach, describe, expect, it, vi } from "vitest";

import OverviewPage from "./page";
import { slowly, streamPage } from "@/test/stream";

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
const user = vi.hoisted(() => ({
  current: { role: "owner", businessId: "b1", farmId: "f1", allFarms: false } as Record<string, unknown>,
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user.current }));
const loaders = vi.hoisted(() => ({
  loadBatches: vi.fn(),
  loadItems: vi.fn(),
  requestToday: async () => "2026-12-21",
}));
vi.mock("@/lib/page-data", () => loaders);
vi.mock("@/lib/farms/service", () => ({
  farmIdsOf: async () => ["f1"],
  moneyScopeOf: async () => ({ businessId: "b1", farmId: null }),
}));
const overview = vi.hoisted(() => vi.fn());
vi.mock("@/lib/finance/overview", () => ({ overview }));
vi.mock("@/lib/onboarding/checklist", () => ({ checklistFor: async () => ({ items: [] }) }));
vi.mock("@/lib/batches/alerts", () => ({
  batchAlerts: async () => [{ batchId: "b1", kind: "vaccine-due", text: "Gumboro is due", href: "/batches/b1" }],
}));
// Each card's drawing is tested on its own; here, only which part shows when.
vi.mock("@/components/onboarding/checklist", () => ({ Checklist: () => <p>Getting started</p> }));
vi.mock("@/components/batch-alerts", () => ({
  BatchAlerts: ({ alerts }: { alerts: { text: string }[] }) => <p>{`Alerts: ${alerts.map((a) => a.text)}`}</p>,
}));
vi.mock("./inventory/_components/used-not-bought", () => ({
  UsedNotBought: ({ items }: { items: unknown[] }) => <p>{`Used and never bought: ${items.length}`}</p>,
}));
vi.mock("./_components/pickup-card", () => ({
  PickupCard: ({ batches }: { batches: { code: string }[] }) => <p>{`To pick up: ${batches.map((b) => b.code)}`}</p>,
}));
vi.mock("./_components/low-stock-card", () => ({
  LowStockCard: ({ items }: { items: { name: string }[] }) => <p>{`Running low: ${items.map((i) => i.name)}`}</p>,
}));
vi.mock("./_components/overview-board", () => ({
  OverviewBoard: ({ data }: { data: { income: string } }) => <p>{`Money board: ${data.income}`}</p>,
}));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));

const page = () => <OverviewPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />;

beforeEach(() => {
  user.current = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
  loaders.loadBatches.mockResolvedValue([
    { id: "b1", code: "B-2026-05", phase: "planned", placedOn: "2026-12-23" },
    { id: "b2", code: "B-2026-04", phase: "active", placedOn: "2026-11-30" },
  ]);
  loaders.loadItems.mockResolvedValue([{ id: "i1", name: "Grower mash", low: true, onHand: 3 }]);
});

describe("the Overview, part by part (17.2)", () => {
  it("shows the checklist, alerts, pick-up and low stock while the money board keeps its skeleton", async () => {
    overview.mockReturnValue(slowly({ income: "₦1,250,000" }, 80));
    const { when, pieces } = await streamPage(page());
    const money = when("Money board: ₦1,250,000");
    for (const card of [
      "Overview",
      "Getting started",
      "Alerts: Gumboro is due",
      "To pick up: B-2026-05",
      "Running low: Grower mash",
    ])
      expect(when(card), card).toBeLessThan(money);
    // Until then, the money board is its outline.
    expect(pieces.slice(0, money).join("")).toContain("Loading the money board");
  });

  it("reads the farm's batches and stock for the cards that share them", async () => {
    overview.mockResolvedValue({ income: "₦0" });
    await streamPage(page());
    expect(loaders.loadBatches).toHaveBeenCalledWith("f1");
    expect(loaders.loadItems).toHaveBeenCalledWith("f1");
  });

  it("keeps every other card when the money board fails", async () => {
    overview.mockRejectedValue(new Error("the database is away"));
    const { html, errors } = await streamPage(page());
    expect(html).not.toContain("Money board:");
    for (const card of ["Getting started", "Alerts: Gumboro is due", "To pick up", "Running low: Grower mash"])
      expect(html).toContain(card);
    expect(errors).toHaveLength(1);
  });

  it("sends staff to their own home page: the Overview is money", async () => {
    user.current = { ...user.current, role: "staff" };
    const { errors } = await streamPage(page());
    expect(String(errors[0])).toContain("redirect /log");
  });
});
