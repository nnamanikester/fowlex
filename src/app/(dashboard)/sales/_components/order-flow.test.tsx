// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderFlow } from "./order-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-07";
const B1 = "b".repeat(24);
const B2 = "c".repeat(24);
const NGOZI = "n".repeat(24);
const SUYA = "s".repeat(24);
const BY_KG = { id: "p1", name: "By weight", pricing: "perKg" as const, priceKobo: 320_000 };
const LIVE = { id: "p2", name: "Live bird", pricing: "perBird" as const, priceKobo: 700_000 };
const batches = [
  { id: B1, code: "B-2026-05", liveBirds: 900, birdGrams: 2_200 },
  { id: B2, code: "B-2026-06", liveBirds: 400, birdGrams: 2_000 },
];
const customers = [
  { id: NGOZI, name: "Mama Ngozi" },
  { id: SUYA, name: "Suya Spot" },
];

let sent: Record<string, unknown>[] = [];
let quote: Record<string, unknown> = {};
let refuse: { code: string; message: string } | null = null;
beforeEach(() => {
  sent = [];
  refuse = null;
  quote = { pricing: "perKg", priceKobo: 320_000, contract: null, owedKobo: 0, limitKobo: null, termsDays: 7 };
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/sales/quote")) return new Response(JSON.stringify(quote), { status: 200 });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push(body);
      if (refuse && body.confirm !== true) return new Response(JSON.stringify({ error: refuse }), { status: 409 });
      return new Response(JSON.stringify({ id: "o1", number: "SO-2026-0012", customerName: "Mama Ngozi" }), {
        status: 201,
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
function show(over: Partial<React.ComponentProps<typeof OrderFlow>> = {}) {
  const calls = { onSaved: vi.fn(), onClose: vi.fn(), onFull: vi.fn() };
  render(<OrderFlow customers={customers} batches={batches} prices={[BY_KG]} today={TODAY} {...calls} {...over} />);
  return calls;
}

describe("a new order, one question at a time", () => {
  it("books birds for a customer from a batch, going tomorrow, at the price list, as the old form sent it", async () => {
    const { onSaved } = show();
    expect(heading("Who is the order for?")).toBeTruthy();
    tap(/^Mama Ngozi/);
    // Only birds to sell: what isn't asked. Two batches: which one is.
    expect(heading("From which batch?")).toBeTruthy();
    tap(/^B-2026-05/);
    expect(heading("How many birds?")).toBeTruthy();
    tap("200");
    tap(/^Next/);
    expect(heading("When does it go?")).toBeTruthy();
    tap(/^Tomorrow/);
    tap(/^Next/);
    // One price on the list: chosen already.
    expect(heading("Is this right?")).toBeTruthy();
    expect(
      screen.getByText("Booked 200 birds from B-2026-05 for Mama Ngozi, going on 8 Dec, for about ₦1,408,000."),
    ).toBeTruthy();
    expect(screen.getByText("By weight: it's weighed when it's delivered.")).toBeTruthy();
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Delivery charge"), { target: { value: "5000" } });
    fireEvent.change(screen.getByLabelText(/^Notes/), { target: { value: "Call at the gate" } });
    expect(
      screen.getByText("Booked 200 birds from B-2026-05 for Mama Ngozi, going on 8 Dec, for about ₦1,413,000."),
    ).toBeTruthy();
    tap(/Book the order/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith("SO-2026-0012 booked for Mama Ngozi."));
    // Just what the old order form sent for the same order.
    expect(sent).toEqual([
      {
        customerId: NGOZI,
        deliveryDate: "2026-12-08",
        lines: [{ batchId: B1, birds: 200, weightGrams: 0, priceKobo: 320_000, pricing: "perKg" }],
        eggLines: [],
        chickLines: [],
        deliveryKobo: 500_000,
        notes: "Call at the gate",
        confirm: false,
        requestId: expect.any(String),
      },
    ]);
    // Next time Mama Ngozi is the usual one.
    cleanup();
    show();
    expect(screen.getByRole("button", { name: /^Mama Ngozi/ }).textContent).toContain("Usually this");
  });

  it("takes the price from their contract, and asks for a choice between several prices otherwise", async () => {
    quote = { ...quote, pricing: "perBird", priceKobo: 650_000, contract: { id: "k1", number: "CON-2026-0003" } };
    show({ customerId: NGOZI, batches: [batches[0]], prices: [BY_KG, LIVE] });
    // For a customer's page: who isn't asked; one batch: which isn't either.
    expect(heading("How many birds?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "10" } });
    tap(/^Next/);
    await screen.findByRole("heading", { name: "When does it go?" });
    // The quote has come: the contract prices it, so the price isn't asked.
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    tap(/^Next/);
    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.getByText("Booked 10 birds from B-2026-05 for Mama Ngozi, going today, for ₦65,000.")).toBeTruthy();
    expect(screen.getByText("Priced by their contract CON-2026-0003.")).toBeTruthy();
  });

  it("asks the price when there are several, then books eggs and birds together", async () => {
    show({ prices: [BY_KG, LIVE], eggTrays: 40, trayPriceKobo: 300_000 });
    tap(/^Suya Spot/);
    expect(heading("What are they buying?")).toBeTruthy();
    tap(/^Birds and eggs/);
    tap(/^B-2026-06/);
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "20" } });
    tap(/^Next/);
    tap("10");
    tap(/^Next/);
    tap(/^Next/);
    expect(heading("What price?")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Live bird/ }));
    tap(/^Next/);
    expect(
      screen.getByText("Booked 20 birds and 10 trays of eggs from B-2026-06 for Suya Spot, going today, for ₦170,000."),
    ).toBeTruthy();
    tap(/Book the order/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      lines: [{ batchId: B2, birds: 20, pricing: "perBird", priceKobo: 700_000 }],
      eggLines: [{ trays: 10, priceKobo: 300_000 }],
    });
  });

  it("says what they owe against their limit, and books over it only when told to", async () => {
    quote = { ...quote, owedKobo: 5_000_000, limitKobo: 6_000_000 };
    refuse = { code: "over_credit", message: "Mama Ngozi would owe ₦114,000, over their limit of ₦60,000." };
    const { onSaved } = show({ batches: [batches[0]], prices: [LIVE] });
    tap(/^Mama Ngozi/);
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "10" } });
    tap(/^Next/);
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    tap(/^Next/);
    expect(
      await screen.findByText("Mama Ngozi already owes ₦50,000 of their ₦60,000 limit: this order takes them over it."),
    ).toBeTruthy();
    tap(/Book the order/);
    expect((await screen.findByRole("alert")).textContent).toContain("over their limit");
    tap(/Book it anyway/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent.map((b) => b.confirm)).toEqual([false, true]);
  });

  it("books chicks at a price asked once, and opens the full form for several batches", () => {
    const { onFull } = show({ chicksInStock: 300 });
    tap(/^Suya Spot/);
    tap(/^Day-old chicks/);
    tap("100");
    tap(/^Next/);
    tap(/^Next/);
    expect(heading("What price a chick?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type the price a chick.");
    tap("Back");
    tap("Back");
    tap("Back");
    tap(/^Birds$/);
    tap(/Use the full form/);
    expect(onFull).toHaveBeenCalled();
  });

  it("with no signal keeps the order on the phone", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    try {
      show({ batches: [batches[0]], prices: [LIVE] });
      tap(/^Mama Ngozi/);
      tap(/^Next/);
      tap(/^Next/);
      tap(/Book the order/);
      expect(await screen.findByText("Saved on this phone")).toBeTruthy();
      expect(screen.getByText("Booked 1 bird from B-2026-05 for Mama Ngozi, going today, for ₦7,000.")).toBeTruthy();
    } finally {
      online.mockRestore();
    }
  });
});
