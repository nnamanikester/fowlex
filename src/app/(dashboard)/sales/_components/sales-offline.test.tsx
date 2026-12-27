// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrdersList } from "./orders-list";
import { SellNow } from "./sell-now";
import { CustomerSheet } from "../../customers/_components/customer-sheet";
import type { CustomerView } from "@/lib/customers/service";
import { enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Selling on the phone with no signal (18.8): what's sold comes off what's for sale at once, as
 * "about"; a sale waiting to send is listed with its number to come; a customer changed offline is
 * kept on the phone with the version it was opened at.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/sales",
  useSearchParams: () => new URLSearchParams(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const TODAY = "2026-12-27";
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const wrap = (node: React.ReactNode) =>
  render(
    <WorkspaceProvider me={{ id: "u", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]}>
      {node}
    </WorkspaceProvider>,
  );
const sale = (n: number) => ({
  requestId: `sal-000${n}-abcd`,
  url: "/api/sales/quick",
  body: { birds: 30, pricing: "perBird", priceKobo: 700_000, paidBy: "cash" },
  label: "Sold 30 birds, paid in cash",
  savedAt: new Date().toISOString(),
});

beforeEach(() => {
  newPhone({ indexedDB: false });
  setOnline(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  );
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("selling with no signal", () => {
  it("takes what's sold on this phone off what's for sale at once, as about", async () => {
    wrap(
      <SellNow batches={[{ id: "b1", code: "B-2026-05", free: 120 }]} prices={[]} today={TODAY} simulated={false} />,
    );
    expect(screen.getByText("120 birds free.")).toBeTruthy();
    act(() => enqueue(sale(1)));
    expect(await screen.findByText("About 90 birds free.")).toBeTruthy();
  });

  it("lists a sale waiting to send, its number to come", async () => {
    enqueue(sale(2));
    wrap(<OrdersList orders={[]} customers={[]} batches={[]} today={TODAY} canWrite={false} />);
    expect(await screen.findByText("Order (number when it sends)")).toBeTruthy();
    expect(screen.getByText("Sold 30 birds, paid in cash")).toBeTruthy();
    expect(screen.getByText("On this phone")).toBeTruthy();
  });

  it("keeps a customer's change on the phone, with the version it was opened at", async () => {
    const grill = {
      id: "c1",
      version: 3,
      name: "The Grill",
      type: "lounge",
      phone: "",
      email: "",
      address: "",
      contactName: "",
      notes: "",
      termsDays: 14,
      creditLimitKobo: null,
      status: "active",
      hasLogin: false,
      invited: false,
      walkIn: false,
    } as unknown as CustomerView;
    const onSaved = vi.fn();
    wrap(<CustomerSheet customer={grill} onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "The Grill Lounge" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "The Grill Lounge saved on this phone. It sends by itself when you're online.",
        expect.objectContaining({ name: "The Grill Lounge" }),
      ),
    );
    expect((await keptFor(ADA)).queued).toMatchObject([
      { url: "/api/customers/c1", method: "PATCH", version: 3, body: { name: "The Grill Lounge" } },
    ]);
  });
});
