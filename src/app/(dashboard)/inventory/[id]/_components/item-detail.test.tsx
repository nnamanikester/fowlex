// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ItemDetail } from "./item-detail";
import type { ItemView } from "@/lib/inventory/items";
import type { MovementView } from "@/lib/inventory/movements";
import type { LedgerRow } from "@/lib/inventory/stock";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const ITEM: ItemView = {
  id: "i1",
  name: "Starter feed",
  category: "feed",
  unit: "bag",
  unitKg: 25,
  reorderLevel: null,
  notes: "",
  version: 0,
  archived: false,
  low: false,
  onHand: 30,
  valueKobo: 55_500_000,
  avgCostKobo: 1_850_000,
  shortSince: null,
};
const row = (fields: Partial<LedgerRow<MovementView>>): LedgerRow<MovementView> => ({
  id: "m1",
  type: "opening",
  date: "2026-12-01",
  quantity: 30,
  unitCostKobo: 1_850_000,
  createdAt: "2026-12-01T09:00:00.000Z",
  batchId: null,
  source: null,
  notes: "",
  transfer: null,
  valueKobo: 55_500_000,
  balance: 30,
  balanceValueKobo: 55_500_000,
  ...fields,
});
const FARMS = [
  { id: "f2", name: "South site" },
  { id: "f3", name: "East site" },
];

const show = (props: Partial<Parameters<typeof ItemDetail>[0]> = {}) =>
  render(
    <ItemDetail
      item={ITEM}
      movements={[row({})]}
      batches={[]}
      allBatches={{}}
      today="2026-12-10"
      canWrite
      farms={FARMS}
      {...props}
    />,
  );

let sent: { url: string; body: unknown }[];
let answer: () => Response;
beforeEach(() => {
  sent = [];
  answer = () =>
    new Response(
      JSON.stringify({ id: "t1", quantity: 10, toFarm: { id: "f3", name: "East site" }, valueKobo: 18_500_000 }),
      { status: 201 },
    );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // The help link asks which guides there are, once a session.
      if (url.startsWith("/api/help")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("an item's page", () => {
  it("moves 5 bags to another farm in four taps: Move, the farm, Next, Move it (the plan's check)", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Move to another farm" })); // 1
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Which farm is the Starter feed going to?" })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /East site/ })); // 2
    expect(within(sheet).getByText("30 bags in store.")).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText("Bags to move"), { target: { value: "5" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ })); // 3
    expect(
      within(sheet).getByText(
        "Move 5 bags of Starter feed to East site today, about ₦92,500 of stock. They go at what they cost; nothing is added to spending.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Move it" })); // 4

    expect(await within(sheet).findByText("5 bags of Starter feed moved to East site.")).toBeTruthy();
    expect(sent[0].url).toBe("/api/inventory/transfers");
    expect(sent[0].body).toMatchObject({ itemId: "i1", toFarmId: "f3", quantity: 5, date: "2026-12-10", notes: "" });
    expect(refresh).toHaveBeenCalled();
  });

  it("opens the count, the use and the first count from its buttons", () => {
    show({ movements: [], batches: [{ id: "b1", code: "B-2026-05" }] });
    fireEvent.click(screen.getByRole("button", { name: "Opening stock" }));
    expect(screen.getByRole("heading", { name: "How many bags of Starter feed are on the shelf now?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Count stock" }));
    expect(screen.getByRole("heading", { name: "How many bags of Starter feed are there?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Record usage" }));
    expect(screen.getByRole("heading", { name: "How many bags of Starter feed were used?" })).toBeTruthy();
  });

  it("isn't offered on a business with one farm, and the history says where stock went or came from", () => {
    show({
      farms: [],
      movements: [
        row({ id: "m3", type: "transfer", quantity: 4, transfer: { farmId: "f3", farm: "East site" } }),
        row({ id: "m2", type: "transfer", quantity: -10, transfer: { farmId: "f2", farm: "South site" } }),
      ],
    });
    expect(screen.queryByRole("button", { name: "Move to another farm" })).toBeNull();
    expect(screen.getByText("Moved to South site")).toBeTruthy();
    expect(screen.getByText("Moved from East site")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Delete this move record" })).toHaveLength(2);
  });

  it("undoes a move on both farms", async () => {
    answer = () => new Response(null, { status: 204 });
    show({
      movements: [row({ id: "m2", type: "transfer", quantity: -10, transfer: { farmId: "f2", farm: "South site" } })],
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete this move record" }));
    expect(screen.getByText("The stock goes back, here and on South site. It stays in the audit log.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo move" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Move undone on both farms."));
    expect(sent[0].url).toBe("/api/inventory/movements/m2");
  });
});
