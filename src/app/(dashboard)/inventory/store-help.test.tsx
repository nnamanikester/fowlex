// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CountFlow } from "./[id]/_components/count-flow";
import { MoveFlow } from "./[id]/_components/move-flow";
import { UseFlow } from "./[id]/_components/use-flow";
import { AddItemFlow } from "./_components/add-item-flow";
import { CountsToCheck } from "./_components/counts-to-check";
import { DisposeFlow } from "./equipment/_components/dispose-flow";
import { EquipmentFlow } from "./equipment/_components/equipment-flow";
import { forgetHelpLinks } from "@/components/help/help-link";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams(),
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const guide = { slug: "feed-and-stock", title: "Keep track of feed and stock", summary: "The store." };
beforeEach(() => {
  forgetHelpLinks();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            screens: Object.fromEntries(
              [
                "sheet:add-item",
                "sheet:stock-count",
                "sheet:stock-use",
                "sheet:stock-move",
                "sheet:count-check",
                "sheet:equipment",
                "sheet:equipment-sold",
              ].map((k) => [k, guide]),
            ),
          }),
          { status: 200 },
        ),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ITEM = { id: "i1", name: "Starter feed", unit: "bag" as const, onHand: 4, avgCostKobo: null, lastBought: null };
const COUNT = {
  id: "c1",
  version: 0,
  date: "2026-12-07",
  countedByName: "Tunde",
  status: "waiting" as const,
  lines: [{ itemId: "i1", name: "Starter feed", unit: "bag", counted: 3, expected: 4, difference: -1, applied: false }],
};

/** Every store flow opens its guide from "How this works", without leaving it. */
describe("the store's flows explain themselves", () => {
  it.each([
    ["add an item", () => <AddItemFlow onClose={vi.fn()} onAdded={vi.fn()} />],
    ["count", () => <CountFlow item={ITEM} today="2026-12-10" onClose={vi.fn()} onSaved={vi.fn()} />],
    ["use", () => <UseFlow item={ITEM} batches={[]} today="2026-12-10" onClose={vi.fn()} onSaved={vi.fn()} />],
    [
      "move",
      () => (
        <MoveFlow
          item={ITEM}
          farms={[{ id: "f2", name: "South" }]}
          today="2026-12-10"
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      ),
    ],
    ["equipment", () => <EquipmentFlow suppliers={[]} today="2026-12-10" onClose={vi.fn()} onSaved={vi.fn()} />],
    [
      "sold or scrapped",
      () => (
        <DisposeFlow
          asset={{ id: "a1", name: "Generator", bookValueKobo: 1, purchasedOn: "2026-01-01" }}
          today="2026-12-10"
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      ),
    ],
  ])("%s", async (_, ui) => {
    render(
      <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]}>
        {ui()}
      </WorkspaceProvider>,
    );
    expect(await screen.findByRole("button", { name: "How this works" })).toBeTruthy();
  });

  it("checking a count", async () => {
    render(<CountsToCheck counts={{ rows: [COUNT], total: 1, page: 1, size: 10 }} today="2026-12-10" />);
    screen.getByRole("button", { name: /Tunde counted/ }).click();
    expect(await screen.findByRole("button", { name: "How this works" })).toBeTruthy();
  });
});
