// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowHost } from "./host";
import { ChicksFlow } from "@/app/(dashboard)/batches/_components/chicks-flow";
import { SpendFlow } from "@/app/(dashboard)/expenses/_components/spend-flow";
import { OutboxIndicator } from "@/components/shell/outbox-indicator";
import { DEFAULT_CATEGORIES } from "@/lib/expenses/categories";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/batches",
  useSearchParams: () => new URLSearchParams(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-26";
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: null };
const PEN = "f".repeat(24);
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
/** What's waiting on the phone for Ada. */
const queue = async () => (await keptFor(ADA)).queued;

let sent: { url: string; body: Record<string, unknown> }[] = [];
let houses: "save" | "taken" = "save";
beforeEach(() => {
  sent = [];
  houses = "save";
  newPhone({ indexedDB: false });
  setOnline(true);
  setOutboxOwner(ADA);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/houses" && method === "GET") return Response.json([{ id: PEN, name: "Pen A" }]);
      if (method === "GET") return Response.json({});
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, body });
      if (url === "/api/houses" && houses === "taken")
        return Response.json(
          {
            error: {
              code: "duplicate_name",
              message: "There's already a house called Pen A. Use another name.",
              field: "name",
            },
          },
          { status: 409 },
        );
      return Response.json({ ...body, code: "B-2026-02", placed: 500, houseName: "Pen A" }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  setOutboxOwner(null);
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const shell = (node: React.ReactNode) =>
  render(
    <WorkspaceProvider me={{ id: "u", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
      <FlowHost allowed={["inventory.write", "settings.manage"]} termsDays={14}>
        {node}
      </FlowHost>
    </WorkspaceProvider>,
  );

describe("an item added offline, used offline", () => {
  it("keeps a spend with an item added inside it, and sends them in order when the signal is back", async () => {
    setOnline(false);
    const onSaved = vi.fn();
    shell(
      <SpendFlow
        categories={DEFAULT_CATEGORIES}
        suppliers={[]}
        items={[]}
        batches={[]}
        today={TODAY}
        canPay={false}
        onSaved={onSaved}
        onFull={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    tap(/^Stock/);
    tap(/^Add a new item/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Wood shavings" } });
    tap(/^Next/);
    tap(/^Next/);
    tap(/^Count what's left/);
    tap("Save");
    // Kept on the phone under its own id; the spend carries on with it.
    expect(await screen.findByRole("heading", { name: "How many bags?" })).toBeTruthy();
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "9000" } });
    tap(/^Next/);
    tap(/^Paid in cash/);
    tap(/^Next/);
    tap(/^Save/);
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(sent).toEqual([]);
    const [item, spend] = await queue();
    expect(item).toMatchObject({ url: "/api/inventory/items", adds: { kind: "item", name: "Wood shavings" } });
    expect(spend).toMatchObject({
      url: "/api/expenses",
      after: [{ requestId: item.requestId, field: "lines.0.itemId" }],
    });

    setOnline(true);
    await act(() => flushOutbox());
    expect(sent.map((s) => s.url)).toEqual(["/api/inventory/items", "/api/expenses"]);
    expect((sent[1].body.lines as { itemId: string }[])[0].itemId).toBe(sent[0].body.id);
  });
});

function chicksIn() {
  shell(
    <ChicksFlow
      mode="place"
      houses={[]}
      hatcheries={[]}
      last={null}
      today={TODAY}
      canPay={false}
      canManageHouses
      onClose={vi.fn()}
    />,
  );
}

/** With no signal: chicks into a house added inside the flow, both kept on the phone. */
async function chicksOffline() {
  setOnline(false);
  chicksIn();
  tap(/Grown for meat/);
  tap(/^Add a new house/);
  fireEvent.change(screen.getByLabelText("The house's name"), { target: { value: "Pen A" } });
  tap(/^Next/);
  fireEvent.change(screen.getByLabelText("Birds it holds"), { target: { value: "2000" } });
  tap("Add Pen A");
  expect(await screen.findByRole("heading", { name: "How many chicks came?" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Chicks"), { target: { value: "500" } });
  tap(/^Next/);
  fireEvent.change(screen.getByLabelText(/breed/i), { target: { value: "Ross 308" } });
  tap(/^Next/);
  fireEvent.change(screen.getByLabelText("The hatchery's name"), { target: { value: "Zartech" } });
  tap(/^Next/);
  fireEvent.change(screen.getByLabelText(/price/i), { target: { value: "850" } });
  tap(/^Next/);
  tap(/^Paid in cash/);
  tap(/^Put 500 in/);
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "500 chicks in Pen A are saved on this phone. They send by themselves when you're online.",
    ),
  );
}

describe("a house added offline, used offline", () => {
  it("keeps the chicks and the house they went into, and sends them in order", async () => {
    await chicksOffline();
    const [house, batch] = await queue();
    expect(house).toMatchObject({ url: "/api/houses", adds: { kind: "house", name: "Pen A" } });
    expect(batch).toMatchObject({
      url: "/api/batches",
      body: { houseId: house.body.id },
      after: [{ requestId: house.requestId, field: "houseId" }],
    });
    setOnline(true);
    await act(() => flushOutbox());
    expect(sent.map((s) => s.url)).toEqual(["/api/houses", "/api/batches"]);
    expect(sent[1].body.houseId).toBe(sent[0].body.id);
  });

  it("holds the batch when the house is refused, says why, and sends it into the house already there", async () => {
    await chicksOffline();
    houses = "taken";
    setOnline(true);
    await act(() => flushOutbox());
    expect(sent.map((s) => s.url)).toEqual(["/api/houses"]);
    expect((await queue()).map((q) => q.url)).toEqual(["/api/batches"]);

    cleanup();
    render(<OutboxIndicator />);
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    expect(
      screen.getByText(
        "Pen A wasn't saved: there's already a house called Pen A. Putting 500 chicks in Pen A is waiting.",
      ),
    ).toBeTruthy();
    tap("Use the house already there");
    await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/api/houses", "/api/batches"]));
    expect(sent[1].body.houseId).toBe(PEN);
  });
});
