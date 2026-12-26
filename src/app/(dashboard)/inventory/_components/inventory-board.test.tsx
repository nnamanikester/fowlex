// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type FarmItem, InventoryBoard } from "./inventory-board";
import { setActingFarm } from "@/lib/farms/acting";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams("view=stock"),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() } }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];
const item = (id: string, name: string, farmId: string): FarmItem => ({
  id,
  name,
  category: "feed",
  unit: "bag",
  unitKg: 25,
  reorderLevel: null,
  notes: "",
  version: 0,
  archived: false,
  low: false,
  onHand: 10,
  valueKobo: 0,
  avgCostKobo: 0,
  shortSince: null,
  farmId,
});
const ITEMS = [item("i1", "Starter feed", "f1"), item("i2", "Grower feed", "f2")];

const show = (allFarms = true) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={FARMS}
      farmId="f1"
      allFarms={allFarms}
      canSeeAll
      batches={[]}
    >
      <InventoryBoard items={allFarms ? ITEMS : ITEMS.slice(0, 1)} canWrite showMoney={false} />
    </WorkspaceProvider>,
  );

let sent: { url: string; headers: Record<string, string>; body: unknown }[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // The help link asks which guides there are, once a session.
      if (url.startsWith("/api/help")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      sent.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response("{}", { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActingFarm(null);
});

describe("stock on every farm", () => {
  it("lists both farms' items, each saying whose, and filters by farm", async () => {
    show();
    const list = screen.getByRole("list");
    expect(within(list).getByText("Starter feed")).toBeTruthy();
    expect(within(list).getByText(/North site/)).toBeTruthy();
    expect(within(list).getByText("Grower feed")).toBeTruthy();
    expect(within(list).getByText(/South site/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    expect(screen.queryByText("Starter feed")).toBeNull();
    expect(screen.getByText("Grower feed")).toBeTruthy();
  });

  it("asks which farm a new item goes to, and sends it there", async () => {
    show();
    fireEvent.click(screen.getAllByRole("button", { name: /Add item/ })[0]);
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Which farm's store is it for?" })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /South site/ }));
    fireEvent.change(within(sheet).getByLabelText("Name"), { target: { value: "Litter" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    // Counted in the store, or logged every day.
    fireEvent.click(within(sheet).getByRole("button", { name: /^Count what's left/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      url: "/api/inventory/items",
      body: { name: "Litter", category: "litter", logDaily: false },
    });
    expect(sent[0].headers["x-fowlex-farm"]).toBe("f2");
    expect(refresh).toHaveBeenCalled();
  });

  it("on one farm, doesn't ask or say whose", () => {
    show(false);
    expect(screen.queryByText(/North site/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /Add item/ })[0]);
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "What's it called?" })).toBeTruthy();
  });
});
