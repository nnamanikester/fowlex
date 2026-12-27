// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BatchDetail } from "./batch-detail";
import type { BatchView } from "@/lib/batches/service";
import { WorkspaceProvider } from "@/lib/workspace";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The sheets have their own tests; here, only that they open with what they choose from.
vi.mock("../../../_components/batch-sheet", () => ({
  BatchSheet: ({ open, houses, hatcheries }: { open: boolean; houses: { name: string }[]; hatcheries: unknown[] }) =>
    open ? <p>{`Editing, ${houses.map((h) => h.name)} to choose, ${hatcheries.length} hatchery`}</p> : null,
}));
vi.mock("../../../_components/pickup-flow", () => ({ PickUpFlow: () => <p>Picking up</p> }));
vi.mock("../close-flow", () => ({
  CloseFlow: ({ lastRecord }: { lastRecord: string }) => <p>{`Closing, last record ${lastRecord}`}</p>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BATCH = {
  id: "b1",
  code: "B-2026-05",
  type: "broiler",
  phase: "active",
  breed: "Ross 308",
  houseId: "h1",
  houseName: "House 2",
  placedOn: "2026-12-01",
  placed: 1000,
  liveBirds: 990,
  ageDays: 20,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  totals: { deaths: 10, culls: 0, sold: 0 },
} as unknown as BatchView;

function draw(props: Partial<React.ComponentProps<typeof BatchDetail>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WorkspaceProvider me={{ id: "m1", name: "Ada", email: "a@f.ng", role: "owner" }} businessId="biz" batches={[]}>
        <BatchDetail
          batch={BATCH}
          today="2026-12-21"
          tab="overview"
          canWrite
          canLog
          canManageHouses
          showCosts
          showSales={false}
          {...props}
        >
          <p>The open tab</p>
        </BatchDetail>
      </WorkspaceProvider>
    </QueryClientProvider>,
  );
}

const options = (lastRecord = "2026-12-20") =>
  vi.fn(async () =>
    Response.json({
      houses: [{ id: "h1", name: "House 2" }],
      hatcheries: [{ id: "s1", name: "Amo Byng", chicks: true, payable: false }],
      lastRecord,
    }),
  );

async function choose(item: string) {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "B-2026-05 actions" })));
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: item })));
}

describe("a batch's page frame (17.3)", () => {
  it("shows the header, the tabs the person may open and the open tab, asking for nothing else", () => {
    const fetch = options();
    vi.stubGlobal("fetch", fetch);
    draw();
    expect(screen.getByRole("heading", { name: "B-2026-05" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "House 2" }).getAttribute("href")).toBe("/batches/houses/h1");
    const tabs = screen.getAllByRole("link").map((l) => l.textContent);
    expect(tabs).toEqual(expect.arrayContaining(["Overview", "Daily logs", "Health", "Costs"]));
    expect(tabs).not.toContain("Sales");
    expect(screen.getByText("The open tab")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fetches the houses and hatcheries when the edit sheet opens", async () => {
    const fetch = options();
    vi.stubGlobal("fetch", fetch);
    draw();
    await choose("Edit batch");
    expect(await screen.findByText("Editing, House 2 to choose, 1 hatchery")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/flows/batch?batchId=b1", expect.objectContaining({ method: "GET" }));
  });

  it("closes from the day of its last record", async () => {
    vi.stubGlobal("fetch", options("2026-12-19"));
    draw();
    await choose("Close batch");
    expect(await screen.findByText("Closing, last record 2026-12-19")).toBeTruthy();
  });

  it("says so when what the sheet needs doesn't load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "x", message: "Fowlex is away." } }, { status: 500 })),
    );
    draw();
    await choose("Edit batch");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText(/Editing/)).toBeNull();
    expect(toast.error).toHaveBeenCalledWith("Fowlex is away.");
  });
});
