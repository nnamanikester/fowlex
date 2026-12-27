import { describe, expect, it, vi } from "vitest";

import HatcheryPage from "./page";
import { streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/farms/service", () => ({ pageFarm: async (u: unknown) => ({ user: u, farms: null }) }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21" }));
vi.mock("@/components/on-farm", () => ({ OnFarm: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/farm-choice", () => ({ FarmTabs: () => null }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
vi.mock("../_components/require-feature", () => ({
  RequireFeature: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/hatchery/analytics", () => ({ hatcheryAnalytics: async () => ({ settings: [] }) }));
vi.mock("@/lib/hatchery/settings", () => ({ setChoices: async () => [] }));
vi.mock("@/lib/houses/service", () => ({ listHouses: async () => [] }));
vi.mock("@/lib/assets/service", () => ({ listAssets: async () => [] }));
const costs = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hatchery/service", () => ({ listIncubators: async () => [{ id: "n1" }], hatcheryCosts: costs }));
vi.mock("./_components/hatchery-board", () => ({
  HatcheryBoard: ({ children }: { children: React.ReactNode }) => (
    <section>
      <p>The calendar</p>
      {children}
    </section>
  ),
}));
vi.mock("./_components/settings", () => ({ Settings: () => <p>Eggs set</p>, Hatched: () => null }));
vi.mock("./_components/incubators", () => ({
  Incubators: ({ incubators, costs }: { incubators: unknown[]; costs: React.ReactNode }) => (
    <div>
      <p>{`${incubators.length} incubator`}</p>
      {costs}
    </div>
  ),
  RunningCosts: () => <p>Running costs</p>,
}));

describe("the hatchery, part by part (17.5)", () => {
  it("shows the calendar and the incubators when the month's costs fail", async () => {
    costs.mockRejectedValue(new Error("away"));
    const { html, errors } = await streamPage(
      <HatcheryPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />,
    );
    for (const part of ["The calendar", "Eggs set", "1 incubator"]) expect(html).toContain(part);
    expect(html).not.toContain("Running costs");
    expect(errors).toHaveLength(1);
  });

  it("shows the costs once they load", async () => {
    costs.mockResolvedValue({ month: "2026-12" });
    const { html } = await streamPage(<HatcheryPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(html).toContain("Running costs");
  });
});
