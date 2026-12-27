import { describe, expect, it, vi } from "vitest";

import { renderRequest } from "@/test/server-render";

vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
const listBatches = vi.hoisted(() => vi.fn(async (farmId: string) => [{ id: `b-${farmId}`, code: "B-2026-05" }]));
const listItems = vi.hoisted(() => vi.fn(async (farmId: string) => [{ id: `i-${farmId}`, name: "Grower mash" }]));
vi.mock("@/lib/batches/service", () => ({ listBatches, getBatch: vi.fn(), batchSummaries: vi.fn() }));
vi.mock("@/lib/inventory/items", () => ({ listItems }));

const { loadBatches, loadItems } = await import("./page-data");

/** Parts of one page, each bringing its own data, two of them the same farm's batches. */
async function BatchesCard({ farmId }: { farmId: string }) {
  const batches = await loadBatches(farmId);
  return <p>{batches.map((b) => b.code).join(", ")}</p>;
}
async function PickupCard({ farmId }: { farmId: string }) {
  const batches = await loadBatches(farmId);
  return <p>{`${batches.length} to pick up`}</p>;
}
async function LowStockCard({ farmId }: { farmId: string }) {
  const items = await loadItems(farmId);
  return <p>{`${items.length} running low`}</p>;
}

const page = (
  <main>
    <BatchesCard farmId="f1" />
    <PickupCard farmId="f1" />
    <PickupCard farmId="f2" />
    <LowStockCard farmId="f1" />
  </main>
);

describe("page data shared by a request's parts", () => {
  it("reads a farm's batches once however many parts ask, and each farm once", async () => {
    const sent = await renderRequest(page);
    expect(sent).toContain("B-2026-05");
    expect(sent).toContain("1 to pick up");
    expect(listBatches).toHaveBeenCalledTimes(2);
    expect(listBatches.mock.calls.map(([farm]) => farm).sort()).toEqual(["f1", "f2"]);
    expect(listItems).toHaveBeenCalledTimes(1);
  });

  it("reads afresh on the next request", async () => {
    await renderRequest(page);
    await renderRequest(page);
    expect(listBatches).toHaveBeenCalledTimes(4);
  });
});
