import { describe, expect, it, vi } from "vitest";

import PeoplePage from "./page";
import { streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21", loadBatches: async () => [] }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
vi.mock("./_components/people-tabs", () => ({ PeopleTabs: () => null }));
vi.mock("@/lib/people/service", () => ({
  pageEmployees: async () => ({ rows: [{ id: "e1" }, { id: "e2" }], total: 2, page: 1, size: 50 }),
  peopleSummary: async () => ({ working: 2, left: 0, monthlyKobo: 0 }),
}));
const advances = vi.hoisted(() => vi.fn());
vi.mock("@/lib/people/advances", () => ({ advanceBalances: advances }));
const sent = vi.hoisted(() => ({ owing: null as unknown }));
vi.mock("./_components/people-board", () => ({
  PeopleBoard: ({ employees, owing }: { employees: { rows: unknown[] }; owing: unknown }) => {
    sent.owing = owing;
    return <p>{`${employees.rows.length} people`}</p>;
  },
}));

describe("People, part by part (17.9)", () => {
  it("shows the staff list without waiting for the advances, which follow as they land", async () => {
    let landed = false;
    advances.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            landed = true;
            resolve({ e2: 150_000 });
          }, 60),
        ),
    );
    const { html } = await streamPage(<PeoplePage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(html).toContain("2 people");
    expect(landed).toBe(false);
    await expect(sent.owing).resolves.toEqual({ e2: 150_000 });
    expect(advances).toHaveBeenCalledWith("b1", ["e1", "e2"]);
  });
});
