import { beforeEach, describe, expect, it, vi } from "vitest";

import LogPage from "./page";
import { streamPage } from "@/test/stream";

const user = { role: "staff", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/farms/service", () => ({ pageFarm: async (u: unknown) => ({ user: u, farms: null }) }));
vi.mock("@/components/on-farm", () => ({ OnFarm: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/farm-choice", () => ({ FarmTabs: () => null }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
const data = vi.hoisted(() => ({ requestToday: async () => "2026-12-21", loadBatches: vi.fn() }));
vi.mock("@/lib/page-data", () => data);
vi.mock("@/lib/hatchery/settings", () => ({ listSettings: async () => [] }));
const day = vi.hoisted(() => ({ farmDayOn: vi.fn() }));
vi.mock("@/lib/logs/farm-day", () => day);
// What reaches the farm's day: the batches with birds, in code order, and today's day as saved.
vi.mock("./_components/farm-day", () => ({
  FarmDay: ({ batches, saved }: { batches: { code: string }[]; saved: { id: string } | null }) => (
    <form aria-label="Daily log">{`Log ${batches.map((b) => b.code).join(" ")}; saved ${saved?.id ?? "none"}`}</form>
  ),
}));

const batch = (code: string, over: Record<string, unknown> = {}) => ({
  id: code,
  code,
  houseName: "House",
  phase: "active",
  pickedUp: true,
  liveBirds: 100,
  liveCocks: 0,
  type: "broiler",
  breeder: false,
  placedOn: "2026-12-01",
  ...over,
});

beforeEach(() => {
  data.loadBatches.mockResolvedValue([
    batch("B-2026-10"),
    batch("B-2026-05", { phase: "selling" }),
    batch("B-2025-09", { phase: "closed" }),
    batch("B-2026-11", { pickedUp: false }),
    batch("B-2026-12", { liveBirds: 0 }),
  ]);
  day.farmDayOn.mockResolvedValue(null);
});

describe("the daily log page", () => {
  it("gives the farm's day the batches with birds, in code order", async () => {
    const { html } = await streamPage(<LogPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(html).toContain("Log B-2026-05 B-2026-10; saved none");
  });

  it("opens on today's day when it's saved", async () => {
    day.farmDayOn.mockResolvedValue({ id: "d1" });
    const { html } = await streamPage(<LogPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(html).toContain("saved d1");
    expect(day.farmDayOn).toHaveBeenCalledWith("f1", "2026-12-21");
  });
});
