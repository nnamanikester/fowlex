// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SellNowFlow } from "./sell-now-flow";
import { WorkspaceProvider } from "@/lib/workspace";
import type { FeatureKey } from "@/lib/plans/features";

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
const LIVE = { id: "p1", name: "Live bird", pricing: "perBird" as const, priceKobo: 700_000 };
const BIG = { id: "p2", name: "Big bird", pricing: "perBird" as const, priceKobo: 900_000 };
const batches = [
  { id: B1, code: "B-2026-05", free: 120, birdGrams: 2_200 },
  { id: B2, code: "B-2026-06", free: 80, birdGrams: 2_000 },
];

let sent: { url: string; body: Record<string, unknown> }[] = [];
let quote: Record<string, unknown> = { pricing: "perBird", priceKobo: 700_000, contract: null };
let sale: Record<string, unknown> = {
  invoice: { id: "i1", number: "INV-2026-0040", totalKobo: 28_000_000 },
  collection: null,
};
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/sales/quote"))
        return new Response(JSON.stringify({ owedKobo: 0, limitKobo: null, termsDays: 0, ...quote }), { status: 200 });
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify(sale), { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  quote = { pricing: "perBird", priceKobo: 700_000, contract: null };
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
/** Taps, counted: the step's own check is "four taps and a count". */
let taps = 0;
const counted = (name: string | RegExp) => {
  taps += 1;
  tap(name);
};

function show(over: Partial<React.ComponentProps<typeof SellNowFlow>> = {}, features?: FeatureKey[]) {
  const calls = { onDone: vi.fn(), onClose: vi.fn() };
  render(
    <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]} features={features}>
      <SellNowFlow
        batches={batches}
        prices={[LIVE]}
        customers={[{ id: NGOZI, name: "Mama Ngozi" }]}
        today={TODAY}
        simulated={false}
        {...calls}
        {...over}
      />
    </WorkspaceProvider>,
  );
  return calls;
}

describe("Sell now, one question at a time", () => {
  it("sells 40 birds to a walk-in for cash at the price list in four taps and a count, as the old form saved it", async () => {
    taps = 0;
    const { onDone } = show();
    // Only birds to sell: what isn't asked.
    expect(heading("How many birds?")).toBeTruthy();
    expect(screen.getByText("200 free to sell")).toBeTruthy();
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "40" } });
    counted(/^Next/);
    expect(heading("Who is buying?")).toBeTruthy();
    counted(/^Someone walking in/);
    // One price on the list: it's chosen already, so the price isn't asked.
    expect(heading("How are they paying?")).toBeTruthy();
    counted(/^Cash now/);
    expect(screen.getByText("Sold 40 birds to someone walking in for ₦280,000, paid in cash.")).toBeTruthy();
    counted(/Save: ₦280,000 in cash/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Sold 40 birds for ₦280,000, paid in cash."));
    expect(taps).toBe(4);
    // Just what the old Sell now sheet sent for the same sale.
    expect(sent).toEqual([
      {
        url: "/api/sales/quick",
        body: {
          birds: 40,
          pricing: "perBird",
          priceKobo: 700_000,
          weightGrams: 0,
          paidBy: "cash",
          name: "",
          phone: "",
          requestId: expect.any(String),
        },
      },
    ]);
    // Next time: someone walking in and cash are the usual ones.
    cleanup();
    show();
    tap(/^Next/);
    expect(screen.getByRole("button", { name: /^Someone walking in/ }).textContent).toContain("Usually this");
    tap(/^Someone walking in/);
    expect(screen.getByRole("button", { name: /^Cash now/ }).textContent).toContain("Usually this");
  });

  it("asks the price when there are several, and checks the count against what's free; back keeps the answers", () => {
    show({ prices: [LIVE, BIG] });
    // The price will be asked: counted from the start, so the total never jumps.
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    tap("20");
    expect((screen.getByLabelText("Birds") as HTMLInputElement).value).toBe("20");
    // Never more than are free.
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "300" } });
    expect((screen.getByLabelText("Birds") as HTMLInputElement).value).toBe("200");
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "20" } });
    tap(/^Next/);
    tap(/^Someone walking in/);
    expect(heading("What price?")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Big bird/ }));
    tap(/^Next/);
    tap(/^They'll pay later/);
    expect(screen.getByText("Sold 20 birds to someone walking in for ₦180,000, to be paid later.")).toBeTruthy();
    tap("Back");
    tap("Back");
    expect((screen.getByRole("radio", { name: /Big bird/ }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
  });

  it("sells to a saved customer at their contract's price by weight, with More detail's batch, delivery and discount", async () => {
    quote = { pricing: "perKg", priceKobo: 320_000, contract: { id: "k1", number: "CON-2026-0002" } };
    const { onDone } = show();
    fireEvent.change(screen.getByLabelText("Birds"), { target: { value: "10" } });
    tap(/^Next/);
    tap(/^Mama Ngozi/);
    // Their contract is per kg: did you weigh them?
    expect(await screen.findByRole("heading", { name: "Did you weigh them?" })).toBeTruthy();
    expect(screen.getByText(/about 22 kg from the batch's weight/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("They weigh in all (kg)"), { target: { value: "25" } });
    tap(/^Next/);
    tap(/^Cash now/);
    expect(screen.getByText("Sold 10 birds (25 kg) to Mama Ngozi for ₦80,000, paid in cash.")).toBeTruthy();
    tap(/More detail/);
    expect(screen.getByText(/Their contract CON-2026-0002 sets/)).toBeTruthy();
    tap(/^B-2026-06/);
    fireEvent.change(screen.getByLabelText("Delivery charge"), { target: { value: "2000" } });
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "1000" } });
    expect(screen.getByText("Sold 10 birds (25 kg) to Mama Ngozi for ₦81,000, paid in cash.")).toBeTruthy();
    // Their name is saved already: no name or phone to type.
    expect(screen.queryByLabelText("Their phone")).toBeNull();
    tap(/Save: ₦81,000 in cash/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent[0].body).toMatchObject({
      birds: 10,
      batchId: B2,
      pricing: "perKg",
      priceKobo: 320_000,
      weightGrams: 25_000,
      customerId: NGOZI,
      deliveryKobo: 200_000,
      discountKobo: 100_000,
    });
    expect(sent[0].body).not.toHaveProperty("name");
  });

  it("asks what when there are eggs and chicks too, and a chick's price the first time", async () => {
    const { onDone } = show({
      customers: [],
      eggs: { trays: 12, trayPriceKobo: 300_000 },
      chicks: 400,
    });
    expect(screen.getByText("Step 1")).toBeTruthy();
    expect(heading("What are they buying?")).toBeTruthy();
    tap(/^Day-old chicks/);
    expect(heading("How many chicks?")).toBeTruthy();
    tap("100");
    tap(/^Next/);
    // No saved customers: who isn't asked. No chick price yet: it's asked.
    expect(heading("What price a chick?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type the price a chick.");
    fireEvent.change(screen.getByLabelText("Price a chick"), { target: { value: "600" } });
    tap(/^Next/);
    tap(/^They'll pay later/);
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Their name"), { target: { value: "Agro shop" } });
    expect(screen.getByText("Sold 100 day-old chicks to Agro shop for ₦60,000, to be paid later.")).toBeTruthy();
    tap(/Save: they'll pay later/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringContaining("is waiting to be paid")));
    expect(sent[0].body).toMatchObject({ chicks: 100, chickPriceKobo: 60_000, paidBy: "later", name: "Agro shop" });
    expect(sent[0].body).not.toHaveProperty("birds");
    // The chick's price is remembered.
    cleanup();
    show({ customers: [], eggs: { trays: 12, trayPriceKobo: 300_000 }, chicks: 400 });
    tap(/^Day-old chicks/);
    tap(/^Next/);
    expect(heading("How are they paying?")).toBeTruthy();
  });

  it("sells eggs at the usual tray price", async () => {
    show({ batches: [], customers: [], eggs: { trays: 12, trayPriceKobo: 300_000 } });
    expect(heading("How many trays of eggs?")).toBeTruthy();
    tap("5");
    tap(/^Next/);
    tap(/^Cash now/);
    expect(screen.getByText("Sold 5 trays of eggs to someone walking in for ₦15,000, paid in cash.")).toBeTruthy();
    tap(/Save/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ trays: 5, trayPriceKobo: 300_000, paidBy: "cash" });
  });

  it("offers a transfer only with online payments, and turns into the bank slip", async () => {
    show({}, ["sales", "invoices"]);
    tap(/^Next/);
    tap(/^Someone walking in/);
    expect(screen.queryByRole("button", { name: /^Transfer now/ })).toBeNull();
    cleanup();
    sale = {
      invoice: { id: "i1", number: "INV-2026-0041", totalKobo: 700_000 },
      collection: {
        id: "c1",
        status: "waiting",
        bankName: "Paystack-Titan",
        accountNumber: "1234567890",
        accountName: "Fowlex / Farm",
        amountKobo: 715_000,
        invoiceKobo: 700_000,
        chargeKobo: 15_000,
        invoiceNumber: "INV-2026-0041",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    show();
    tap(/^Next/);
    tap(/^Someone walking in/);
    tap(/^Transfer now/);
    tap(/^Next: an account to pay into/);
    expect(await screen.findByText("Pay by transfer")).toBeTruthy();
    expect(sent[0].body).toMatchObject({ paidBy: "transfer" });
  });

  it("with no signal keeps a cash sale on the phone, and won't start a transfer", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      show();
      tap(/^Next/);
      tap(/^Someone walking in/);
      // A transfer is real money: offered, calmly off, saying why and what can be done instead.
      const transfer = screen.getByRole("button", { name: /^Transfer now/ });
      expect(transfer.getAttribute("aria-disabled")).toBe("true");
      // Only why it's off: the title, then the note on its own line, nothing run into it.
      expect([...transfer.querySelectorAll("span.block")].map((e) => e.textContent)).toEqual([
        "Transfer now",
        "Needs a signal. Take cash, or say they'll pay later: that's kept on this phone.",
      ]);
      tap(/^Cash now/);
      tap(/Save: ₦7,000 in cash/);
      expect(await screen.findByText("Saved on this phone")).toBeTruthy();
      expect(screen.getByText("Sold 1 bird to someone walking in for ₦7,000, paid in cash.")).toBeTruthy();
      expect(sent).toHaveLength(0);
    } finally {
      online.mockRestore();
    }
  });

  it("says when the price is below what the batch needs to break even", () => {
    show({
      batches: [{ ...batches[0], breakEven: { covered: false, perBirdKobo: 750_000, perKgKobo: 340_000 } as never }],
      customers: [],
    });
    tap(/^Next/);
    tap(/^Cash now/);
    expect(screen.getByRole("status").textContent).toBe(
      "Below break-even: B-2026-05 needs ₦7,500 a bird to make back what it has cost.",
    );
  });

  it("says the server's answer when it refuses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: "not_enough_birds", message: "There are 3 birds free to sell." } }),
            {
              status: 409,
            },
          ),
      ),
    );
    show({ customers: [] });
    tap(/^Next/);
    tap(/^Cash now/);
    tap(/Save/);
    expect((await screen.findByRole("alert")).textContent).toBe("There are 3 birds free to sell.");
  });
});
