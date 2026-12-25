// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChicksFlow } from "./chicks-flow";
import { forgetHelpLinks } from "@/components/help/help-link";
import type { BatchView } from "@/lib/batches/service";
import { setActingFarm } from "@/lib/farms/acting";
import type { HouseView } from "@/lib/houses/service";
import { WorkspaceProvider } from "@/lib/workspace";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh, push }),
  usePathname: () => "/batches",
  useSearchParams: () => new URLSearchParams(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-10";
const ZARTECH = "z".repeat(24);
const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

const house = (id: string, name: string, farmId: string, occupied = 0) =>
  ({
    id,
    name,
    farmId,
    capacity: 5000,
    occupied,
    batchCount: occupied ? 1 : 0,
    status: "active",
    system: "deep-litter",
    version: 0,
  }) as HouseView & { farmId: string };
const HOUSES = [house("h1", "House 1", "f1", 900), house("h2", "House 2", "f1"), house("h3", "House 3", "f2")];

const LAST = {
  id: "b1",
  code: "B-2026-08",
  type: "broiler",
  houseId: "h1",
  houseName: "House 1",
  breed: "Ross 308",
  placedOn: "2026-10-20",
  delivered: 1020,
  freeExtras: 20,
  deadOnArrival: 0,
  bookedChicks: null,
  pricePerChickKobo: 85_000,
  supplierId: ZARTECH,
  supplierName: "Zartech",
  targetSellAgeDays: 45,
  targetWeightGrams: 2500,
  pointOfLayAgeDays: 126,
  layWeeks: 52,
} as unknown as BatchView;

const hatcheries = [
  { id: ZARTECH, name: "Zartech", chicks: true, payable: true },
  { id: "a".repeat(24), name: "Amo Byng", chicks: true, payable: false },
];

let sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[];
let reply: () => Response;
let guides: Record<string, unknown> = {};
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  reply = () =>
    new Response(
      JSON.stringify({
        ...LAST,
        id: "new",
        code: "B-2026-09",
        placed: 1000,
        houseName: "House 2",
        chickExpense: { id: "e".repeat(24) },
      }),
      { status: 201 },
    );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: guides }), { status: 200 });
      sent.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : {},
      });
      return reply();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActingFarm(null);
  vi.clearAllMocks();
});

let taps = 0;
const tap = (name: string | RegExp) => {
  taps += 1;
  fireEvent.click(screen.getByRole("button", { name }));
};
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

function show(over: Partial<React.ComponentProps<typeof ChicksFlow>> = {}, workspace: { allFarms?: boolean } = {}) {
  taps = 0;
  const calls = { onClose: vi.fn(), onFull: vi.fn() };
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={FARMS}
      farmId="f1"
      allFarms={workspace.allFarms ?? false}
      canSeeAll
      batches={[]}
    >
      <ChicksFlow
        mode="place"
        houses={HOUSES.filter((h) => workspace.allFarms || h.farmId === "f1")}
        hatcheries={hatcheries}
        last={LAST}
        today={TODAY}
        canPay
        canManageHouses
        {...calls}
        {...over}
      />
    </WorkspaceProvider>,
  );
  return calls;
}

describe("chicks going in, one question at a time", () => {
  it("puts a batch like the last one in with the house, the chicks and “same as last time” in five taps", async () => {
    const { onClose } = show();
    expect(heading("Which house are they going into?")).toBeTruthy();
    // Only the empty houses: House 1 has birds in it.
    expect(screen.queryByRole("button", { name: /^House 1/ })).toBeNull();
    tap(/^House 2/);
    expect(heading("How many chicks came?")).toBeTruthy();
    // The chicks paid for last time, to start with.
    expect((screen.getByLabelText("Chicks") as HTMLInputElement).value).toBe("1000");
    tap(/^Next/);
    expect(heading("Same as last time?")).toBeTruthy();
    tap(/^Yes: Zartech, ₦850 a chick/);
    expect(heading("Are the chicks paid for?")).toBeTruthy();
    tap(/^Paid by transfer/);
    expect(
      screen.getByText(
        "1,000 Ross 308 chicks from Zartech go into House 2 today, ₦850 each: ₦850,000, paid by transfer.",
      ),
    ).toBeTruthy();
    tap(/^Put 1,000 in/);
    expect(taps).toBe(5);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent[0].url).toBe("/api/batches");
    expect(sent[0].body).toMatchObject({
      type: "broiler",
      houseId: "h2",
      placedOn: TODAY,
      breed: "Ross 308",
      delivered: 1000,
      deadOnArrival: 0,
      freeExtras: 0,
      pricePerChickKobo: 85_000,
      supplierId: ZARTECH,
      supplierName: "Zartech",
      // The last batch's targets, not the defaults.
      targetSellAgeDays: 45,
      targetWeightGrams: 2500,
      chicksPaidBy: "transfer",
      confirm: false,
    });
    expect(sent[0].body).not.toHaveProperty("booking");
    expect(toast.success).toHaveBeenCalledWith("B-2026-09 placed: 1,000 birds in House 2.");
    expect(refresh).toHaveBeenCalled();
  });

  it("opens its guide from “How this works”", async () => {
    guides = { "sheet:chicks-in": { slug: "book-a-batch", title: "Book a new batch of chicks", summary: "" } };
    forgetHelpLinks();
    show();
    expect(await screen.findByRole("button", { name: "How this works" })).toBeTruthy();
    guides = {};
    forgetHelpLinks();
  });

  it("offers a house with birds in it only when asked for", () => {
    show();
    tap("Show the houses with birds in them");
    expect(screen.getByRole("button", { name: /^House 1/ }).textContent).toContain("Has 900 birds in it");
  });

  it("says “Step 1” until the path is known, and back keeps every answer", () => {
    show();
    expect(screen.getByText("Step 1")).toBeTruthy();
    tap(/^House 2/);
    tap("One more chick");
    tap(/^Next/);
    tap(/^No, a different hatchery or price/);
    expect(screen.getByText("Step 4 of 7")).toBeTruthy();
    expect(heading("Which hatchery are they from?")).toBeTruthy();
    tap(/^Amo Byng/);
    expect(heading("What does one chick cost?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Price for one chick"), { target: { value: "900" } });
    expect(screen.getByText("₦900,900 for 1,001 chicks.")).toBeTruthy();
    tap("Back");
    tap("Back");
    tap("Back");
    expect((screen.getByLabelText("Chicks") as HTMLInputElement).value).toBe("1001");
  });

  it("asks what they're for and the breed when there's no batch to go by, and takes free chicks", async () => {
    show({ last: null, hatcheries: [] });
    expect(heading("What are the chicks for?")).toBeTruthy();
    tap(/^Layers/);
    tap(/^House 2/);
    expect(heading("How many chicks came?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say how many chicks came.");
    fireEvent.change(screen.getByLabelText("Chicks"), { target: { value: "500" } });
    tap(/^Next/);
    expect(heading("Which breed?")).toBeTruthy();
    tap(/^Isa Brown/);
    // No saved hatcheries: the name is typed.
    expect(heading("Which hatchery are they from?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type the hatchery's name.");
    fireEvent.change(screen.getByLabelText("The hatchery's name"), { target: { value: "Farmer Joe" } });
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Price for one chick"), { target: { value: "0" } });
    tap(/^Next/);
    tap(/^Still owed/);
    expect(screen.getByText("500 Isa Brown chicks from Farmer Joe go into House 2 today, free.")).toBeTruthy();
    // Under More detail: some came dead, and a few extra for free.
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Dead on arrival"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/^Free extras/), { target: { value: "10" } });
    tap(/^Put 500 in/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      type: "layer",
      breed: "Isa Brown",
      delivered: 510,
      deadOnArrival: 3,
      freeExtras: 10,
      pricePerChickKobo: 0,
      supplierId: null,
      supplierName: "Farmer Joe",
      pointOfLayAgeDays: 126,
      layWeeks: 52,
    });
  });

  it("hands a breeder flock over to the full form with the answers so far", () => {
    const { onFull } = show({ last: { ...LAST, type: "layer", breed: "Isa Brown" } as BatchView });
    tap(/^House 2/);
    tap(/^Next/);
    tap(/^Yes: Zartech/);
    tap(/^Paid in cash/);
    tap(/More detail/);
    tap(/Kept with cocks to hatch eggs/);
    expect(onFull).toHaveBeenCalledWith(
      expect.objectContaining({ type: "layer", houseId: "h2", breed: "Isa Brown", delivered: 1000, breeder: true }),
    );
  });

  it("asks before going ahead when the server warns about the house", async () => {
    reply = () =>
      new Response(
        JSON.stringify({
          error: {
            code: "needs_confirmation",
            message: "Check",
            details: { warnings: [{ code: "over_capacity", message: "House 2 holds 5,000: this makes 6,000." }] },
          },
        }),
        { status: 409 },
      );
    show();
    tap(/^House 2/);
    tap(/^Next/);
    tap(/^Yes: Zartech/);
    tap(/^Paid by transfer/);
    tap(/^Put 1,000 in/);
    expect(await screen.findByText("House 2 holds 5,000: this makes 6,000.")).toBeTruthy();
    tap("Put them in anyway");
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body).toMatchObject({ confirm: true, requestId: sent[0].body.requestId });
  });
});

describe("booking chicks", () => {
  it("asks the pick-up day, and pays now through Paystack only when it can work", async () => {
    show({ mode: "book" });
    expect(heading("Which house will they go into?")).toBeTruthy();
    tap(/^House 2/);
    expect(heading("How many chicks are you booking?")).toBeTruthy();
    tap(/^Next/);
    tap(/^Yes: Zartech/);
    expect(heading("When will you pick them up?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Choose the day you'll pick them up.");
    tap(/^In 2 days/);
    tap(/^Next/);
    tap(/^Pay now with Paystack/);
    expect(
      screen.getByText(
        "Booked 1,000 Ross 308 chicks from Zartech, ₦850 each: ₦850,000, paid now through Paystack. Pick them up Saturday, 12 Dec, into House 2.",
      ),
    ).toBeTruthy();
    tap(/^Next: pay ₦850,000/);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith(`/expenses?open=${"e".repeat(24)}&pay=1`));
    expect(sent[0].body).toMatchObject({ booking: true, placedOn: "2026-12-12", chicksPaidBy: "later" });
  });

  it("never offers Paystack to someone who can't pay, a plan without it, or a hatchery without an account", () => {
    const toPaid = () => {
      tap(/^House 2/);
      tap(/^Next/);
      tap(/^Yes: Zartech/);
      tap(/^Tomorrow/);
      tap(/^Next/);
    };
    show({ mode: "book", canPay: false });
    toPaid();
    expect(screen.queryByRole("button", { name: /^Pay now with Paystack/ })).toBeNull();
    cleanup();
    render(
      <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]} features={[]}>
        <ChicksFlow
          mode="book"
          houses={HOUSES}
          hatcheries={hatcheries}
          last={LAST}
          today={TODAY}
          canPay
          canManageHouses
          onClose={vi.fn()}
        />
      </WorkspaceProvider>,
    );
    toPaid();
    expect(screen.queryByRole("button", { name: /^Pay now with Paystack/ })).toBeNull();
  });

  it("asks which farm while every farm is in view, offers its houses, and sends the batch there", async () => {
    show({ mode: "book" }, { allFarms: true });
    expect(heading("Which farm are they for?")).toBeTruthy();
    tap(/^South site/);
    expect(screen.getAllByRole("button", { name: /^House/ }).map((b) => b.textContent)).toEqual([
      expect.stringContaining("House 3"),
    ]);
    tap(/^House 3/);
    tap(/^Next/);
    tap(/^Yes: Zartech/);
    tap(/^Tomorrow/);
    tap(/^Next/);
    tap(/^Paid in cash/);
    tap(/^Book chicks/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].headers["x-fowlex-farm"]).toBe("f2");
    expect(sent[0].body).toMatchObject({ booking: true, houseId: "h3", chicksPaidBy: "cash" });
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    // Cash is the usual way next time.
    cleanup();
    show({ mode: "book" });
    tap(/^House 2/);
    tap(/^Next/);
    tap(/^Yes: Zartech/);
    tap(/^Tomorrow/);
    tap(/^Next/);
    expect(screen.getByRole("button", { name: /^Paid in cash/ }).textContent).toContain("Usually this");
  });

  it("says to add a house first when there are none", () => {
    show({ houses: [] });
    expect(screen.getByText("Add a house first")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add houses" }).getAttribute("href")).toBe("/settings/houses");
  });
});
