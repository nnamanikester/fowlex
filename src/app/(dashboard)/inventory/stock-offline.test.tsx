// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddItemFlow } from "./_components/add-item-flow";
import { InventoryBoard } from "./_components/inventory-board";
import { UseFlow } from "./[id]/_components/use-flow";
import { HatchFlow } from "../hatchery/_components/hatch-flow";
import type { SettingView } from "@/lib/hatchery/settings";
import type { ItemView } from "@/lib/inventory/items";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Stock and the hatchery with no signal (18.6): an item added and used in the same visit lands in
 * order; the store shows what's waiting, "about"; a hatch recorded offline lands once.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/inventory",
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "f1" };
const TODAY = "2026-12-27";
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const wrap = (node: React.ReactNode) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={[{ id: "f1", name: "North site", state: "Ogun" }]}
      farmId="f1"
      batches={[]}
    >
      {node}
    </WorkspaceProvider>,
  );

let calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  newPhone({ indexedDB: false });
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, method: init.method ?? "GET", body });
      return new Response(JSON.stringify({ ...body }), { status: 201 });
    }),
  );
  setOnline(false);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("stock with no signal", () => {
  it("adds an item and uses it in the same visit, and they land in order, the use on the item's own id", async () => {
    let added: (ItemView & { queued?: string }) | null = null;
    const view = wrap(<AddItemFlow onClose={vi.fn()} onSaved={(item) => void (added = item)} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Wood shavings" } });
    tap(/Next/);
    tap(/^Litter/);
    if (screen.queryByRole("button", { name: /^Count what's left/ })) tap(/^Count what's left/);
    tap(/^Save|^Add/);
    await waitFor(() => expect(added).not.toBeNull());
    expect(added!.queued).toEqual(expect.any(String));
    view.unmount();

    wrap(<UseFlow item={added!} batches={[]} today={TODAY} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Whole bags"), { target: { value: "2" } });
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("Saved on this phone")).toBeTruthy();
    const kept = (await keptFor(ADA)).queued;
    expect(kept.map((q) => q.url)).toEqual(["/api/inventory/items", "/api/inventory/movements"]);
    expect(kept[1].after).toEqual([{ requestId: added!.queued, field: "itemId" }]);

    setOnline(true);
    await act(() => flushOutbox());
    expect(calls.map((c) => c.url)).toEqual(["/api/inventory/items", "/api/inventory/movements"]);
    expect(calls[1].body).toMatchObject({ itemId: added!.id, type: "usage", quantity: 2 });
    // Sent: the done screen says so.
    expect(await screen.findByRole("heading", { name: "Sent" })).toBeTruthy();
  });

  it("shows the store with what's waiting on this phone counted in, as about", async () => {
    const feed = {
      id: "i1",
      name: "Starter feed",
      category: "feed",
      unit: "bag",
      unitKg: 25,
      onHand: 10,
      valueKobo: 0,
      reorderLevel: null,
      archived: false,
      low: false,
    } as unknown as ItemView;
    const { enqueue } = await import("@/lib/offline/outbox");
    act(() =>
      enqueue({
        requestId: "use-0001-abcd",
        url: "/api/inventory/movements",
        body: { itemId: "i1", type: "usage", quantity: 3 },
        label: "3 bags of Starter feed used",
        savedAt: new Date().toISOString(),
      }),
    );
    wrap(<InventoryBoard items={[feed]} canWrite={false} showMoney={false} />);
    expect(await screen.findByText(/about\s*7 bags/)).toBeTruthy();
    expect(screen.getByText("On this phone")).toBeTruthy();
  });
});

describe("the hatchery with no signal", () => {
  it("keeps a hatch on the phone and lands it once", async () => {
    const setting = {
      id: "s1",
      number: "S-2026-05",
      version: 3,
      eggs: 600,
      eggsIn: 540,
      candling: { on: "2026-12-15", clear: 50, earlyDead: 10, clearsTo: "sold" },
      transfer: null,
      hatch: null,
      incubatorName: "Incubator A",
      setOn: "2026-12-06",
      hatchOn: TODAY,
      breed: "Noiler",
    } as unknown as SettingView;
    const onDone = vi.fn();
    wrap(
      <HatchFlow
        setting={setting}
        today={TODAY}
        houses={[]}
        canPlace={false}
        onClose={vi.fn()}
        onDone={onDone}
        {...({} as Record<string, never>)}
      />,
    );
    fireEvent.change(screen.getByLabelText("Chicks hatched"), { target: { value: "500" } });
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Culled"), { target: { value: "0" } });
    tap(/^Next/);
    tap(/^Put 500/);
    await waitFor(() =>
      expect(onDone).toHaveBeenCalledWith(
        "S-2026-05 hatched: saved on this phone. It sends by itself when you're online.",
      ),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: "/api/hatchery/settings/s1/hatch", body: { hatched: 500, version: 3 } });

    setOnline(true);
    await act(() => flushOutbox());
    await act(() => flushOutbox());
    expect(calls.filter((c) => c.url === "/api/hatchery/settings/s1/hatch")).toHaveLength(1);
  });
});
