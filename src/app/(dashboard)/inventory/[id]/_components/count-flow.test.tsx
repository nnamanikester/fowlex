// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CountFlow } from "./count-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const FEED = {
  id: "i1",
  name: "Starter feed",
  unit: "bag" as const,
  onHand: 12,
  avgCostKobo: 1_800_000,
  lastBought: { supplierId: null, unitCostKobo: 1_850_000, date: "2026-12-01" },
};
const IZAL = { id: "i2", name: "Izal", unit: "litre" as const, onHand: 3, avgCostKobo: null, lastBought: null };

let sent: { url: string; body: Record<string, unknown> }[];
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify({ id: "m1" }), { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const show = (props: Partial<Parameters<typeof CountFlow>[0]> = {}) => {
  const onSaved = vi.fn();
  render(<CountFlow item={FEED} today={TODAY} onClose={vi.fn()} onSaved={onSaved} {...props} />);
  return { onSaved };
};
const bags = (n: number) => fireEvent.change(screen.getByLabelText("Full bags"), { target: { value: String(n) } });

describe("counting one item", () => {
  it("counts in full bags and the open one; fewer than the store showed comes off at once", async () => {
    const { onSaved } = show();
    expect(heading("How many bags of Starter feed are there?")).toBeTruthy();
    // What's expected isn't shown, so the count is what's really there; no total yet.
    expect(screen.queryByText(/12 bags/)).toBeNull();
    expect(screen.getByText("Step 1")).toBeTruthy();
    bags(9);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" });
    tap(/Next/);
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(
      screen.getByText(
        "Counted 9½ bags of Starter feed today: 2½ bags fewer than the store showed, so they come off stock as used.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      url: "/api/inventory/movements",
      body: { itemId: "i1", type: "count", counted: 9.5, date: TODAY },
    });
    expect(sent[0].body.extra).toBeUndefined();
    expect(typeof sent[0].body.countedAt).toBe("string");
    expect(screen.getByText("Saved")).toBeTruthy();
  });

  it("asks where more came from: bought goes into spending at what it all cost, paid or owed", async () => {
    show();
    bags(14);
    tap(/Next/);
    expect(heading("That's 2 bags more than the store showed. Where did they come from?")).toBeTruthy();
    expect(screen.getByText("Step 2")).toBeTruthy();
    tap(/^Bought, and not recorded/);
    expect(screen.getByText("Step 3 of 5")).toBeTruthy();
    expect(heading("What did the 2 bags cost in all?")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Type what it all cost.")).toBeTruthy();
    // The usual: the last price paid, for the 2.
    tap("Use the usual ₦37,000");
    tap(/Next/);
    tap(/^Still owed/);
    expect(
      screen.getByText(
        "Counted 14 bags of Starter feed today: 2 bags more than the store showed, bought for ₦37,000, still owed. It goes into spending.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ counted: 14, extra: "bought", totalKobo: 3_700_000, paidBy: "later" });
    // The way it was paid is chosen next time.
    expect(window.localStorage.getItem("fowlex.spend.method")).toBe("later");
  });

  it("puts a miscount right with no spending, on another day with a note", async () => {
    show({ item: IZAL });
    expect(heading("How many litres of Izal are there?")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.change(screen.getByLabelText("Litres"), { target: { value: "5" } });
    tap(/Next/);
    tap(/^Miscounted before/);
    tap("More detail");
    fireEvent.change(screen.getByLabelText("Counted on"), { target: { value: "2026-12-09" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Behind the door" } });
    expect(
      screen.getByText(
        "Counted 5 litres of Izal yesterday: 2 litres more than the store showed, miscounted before. The stock is put right with no spending.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      counted: 5,
      extra: "miscounted",
      date: "2026-12-09",
      notes: "Behind the door",
    });
    expect(sent[0].body.totalKobo).toBeUndefined();
  });

  it("asks where it came from again when the count changes going back", () => {
    show();
    bags(14);
    tap(/Next/);
    tap(/^Miscounted before/);
    tap("Back");
    tap("Back");
    bags(12);
    tap(/Next/);
    expect(
      screen.getByText("Counted 12 bags of Starter feed today, just what the store shows. Nothing changes."),
    ).toBeTruthy();
  });

  it("the first count: what's on the shelf, what it all cost, paid or owed, the day it was bought", async () => {
    window.localStorage.setItem("fowlex.spend.method", "transfer");
    show({ opening: true });
    expect(heading("How many bags of Starter feed are on the shelf now?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Say how many there are.")).toBeTruthy();
    bags(10);
    tap(/Next/);
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "180000" } });
    tap(/Next/);
    // Usually by transfer: chosen already, Next goes on.
    expect(screen.getByRole("button", { name: /Paid by transfer.*Usually this/ })).toBeTruthy();
    tap(/Next/);
    tap(/^Yesterday/);
    tap(/Next/);
    expect(
      screen.getByText(
        "10 bags of Starter feed on the shelf (bought yesterday), bought for ₦180,000, paid by transfer. It goes into spending, so the books add up.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      type: "opening",
      quantity: 10,
      totalKobo: 18_000_000,
      paidBy: "transfer",
      date: "2026-12-09",
    });
  });

  it("with no signal, keeps the count on the phone to send later", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    show();
    bags(10);
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("Saved on this phone")).toBeTruthy();
    expect(sent).toHaveLength(0);
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox") ?? "[]")).toMatchObject([
      {
        url: "/api/inventory/movements",
        body: { type: "count", counted: 10 },
        label: "Counted 10 bags of Starter feed",
      },
    ]);
  });

  it("shows a refusal from the farm on the step", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "invalid_movement", message: "Choose the day." } }), {
            status: 400,
          }),
      ),
    );
    show();
    bags(12);
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("Choose the day.")).toBeTruthy();
  });
});
