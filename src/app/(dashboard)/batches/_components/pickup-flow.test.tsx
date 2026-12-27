// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PickUpFlow } from "./pickup-flow";
import type { BatchView } from "@/lib/batches/service";
import type { HouseView } from "@/lib/houses/service";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const BOOKED = {
  id: "b1",
  code: "B-2026-09",
  version: 2,
  houseId: "h2",
  houseName: "House 2",
  placedOn: "2026-12-09",
  bookedChicks: 1000,
  delivered: 1000,
  freeExtras: 0,
  supplierName: "Zartech",
  ageAtPlacementDays: 0,
} as BatchView;
const HOUSES = [
  { id: "h1", name: "House 1", status: "active" },
  { id: "h2", name: "House 2", status: "active" },
  { id: "h9", name: "Old house", status: "retired" },
] as HouseView[];

let sent: Record<string, unknown>[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({ ...BOOKED, placed: 977, houseName: "House 1", shortfall: 20, supplierName: "Zartech" }),
        { status: 200 },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("chicks picked up, one question at a time", () => {
  it("asks how many came and the day, says what the hatchery owes, and puts them in", async () => {
    const onClose = vi.fn();
    render(<PickUpFlow batch={BOOKED} houses={HOUSES} today={TODAY} onClose={onClose} />);
    expect(screen.getByRole("heading", { name: "How many chicks came?" })).toBeTruthy();
    expect(screen.getByText("You paid Zartech for 1,000.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Chicks"), { target: { value: "980" } });
    expect(screen.getByText(/That's 20 fewer than you paid for: Zartech owes you 20/)).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("heading", { name: "When did they go in?" })).toBeTruthy();
    // The day booked is one of the answers, and yesterday is it here.
    tap(/^Today/);
    tap(/^Next/);
    expect(
      screen.getByText("980 chicks go into House 2 today, and B-2026-09 starts at day 0. Zartech owes you 20 chicks."),
    ).toBeTruthy();
    tap("More detail");
    // A retired house isn't offered.
    expect(screen.queryByRole("button", { name: "Old house" })).toBeNull();
    tap("House 1");
    fireEvent.change(screen.getByLabelText("Dead on arrival"), { target: { value: "3" } });
    expect(screen.getByText(/^977 chicks go into House 1 today, 3 dead on arrival, and B-2026-09/)).toBeTruthy();
    tap(/^Put 977 in/);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent[0]).toEqual({
      delivered: 980,
      deadOnArrival: 3,
      freeExtras: 0,
      houseId: "h1",
      pickedUpOn: TODAY,
      version: 2,
      confirm: false,
      requestId: expect.any(String),
    });
    expect(toast.success).toHaveBeenCalledWith("B-2026-09 is in House 1: 977 birds. Zartech owes you 20 chicks.");
    expect(refresh).toHaveBeenCalled();
  });

  it("won't go on with no chicks", () => {
    render(<PickUpFlow batch={BOOKED} houses={HOUSES} today={TODAY} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Chicks"), { target: { value: "0" } });
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say how many chicks came.");
  });
});
