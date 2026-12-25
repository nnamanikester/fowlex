// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UseFlow } from "./use-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-10";
const FEED = { id: "i1", name: "Starter feed", unit: "bag" as const, onHand: 3 };
const ONE = [{ id: "b1", code: "B-2026-05" }];
const TWO = [...ONE, { id: "b2", code: "B-2026-06" }];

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
const show = (batches = ONE, item: Parameters<typeof UseFlow>[0]["item"] = FEED) => {
  const onSaved = vi.fn();
  render(<UseFlow item={item} batches={batches} today={TODAY} onClose={vi.fn()} onSaved={onSaved} />);
  return { onSaved };
};
const NB = (code: string) => code.replace(/-/g, "‑");

describe("recording what was used", () => {
  it("with one batch growing, doesn't ask which: how many, then the sentence", async () => {
    const { onSaved } = show();
    expect(screen.getByRole("heading", { name: "How many bags of Starter feed were used?" })).toBeTruthy();
    expect(screen.getByText("3 bags in the store.")).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Say how many bags were used.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Whole bags"), { target: { value: "2" } });
    tap(/Next/);
    expect(screen.getByText(`Used 2 bags of Starter feed for ${NB("B-2026-05")} today.`)).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      url: "/api/inventory/movements",
      body: { itemId: "i1", type: "usage", quantity: 2, batchId: "b1", date: TODAY },
    });
  });

  it("can say it was for the whole farm, another day, with a note, under More detail", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Whole bags"), { target: { value: "5" } });
    tap(/Next/);
    // More than the store has: said, not stopped.
    expect(screen.getByRole("status").textContent).toContain("Only 3 bags in the store.");
    tap("More detail");
    fireEvent.click(screen.getByRole("combobox", { name: "Used for" }));
    fireEvent.click(screen.getByRole("option", { name: "The whole farm" }));
    fireEvent.change(screen.getByLabelText("Used on"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Spilled" } });
    expect(screen.getByText("Used 5 bags of Starter feed for the whole farm on 1 Dec.")).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ quantity: 5, date: "2026-12-01", notes: "Spilled" });
    expect(sent[0].body.batchId).toBeUndefined();
  });

  it("with several batches, asks which, and keeps the choice going back", async () => {
    show(TWO);
    fireEvent.change(screen.getByLabelText("Whole bags"), { target: { value: "1" } });
    tap(/Next/);
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    tap(new RegExp(NB("B-2026-06")));
    tap("Back");
    expect(screen.getByRole("button", { name: new RegExp(NB("B-2026-06")) }).getAttribute("aria-pressed")).toBe("true");
    tap(/The whole farm/);
    expect(screen.getByText("Used 1 bag of Starter feed for the whole farm today.")).toBeTruthy();
  });

  it("with no signal, keeps it on the phone", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    show([], { id: "i2", name: "Izal", unit: "litre", onHand: 4 });
    fireEvent.change(screen.getByLabelText("Litres"), { target: { value: "1" } });
    tap(/Next/);
    expect(screen.getByText("Used 1 litre of Izal for the whole farm today.")).toBeTruthy();
    tap("Save");
    expect(await screen.findByText("Saved on this phone")).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox") ?? "[]")).toMatchObject([
      { url: "/api/inventory/movements", body: { type: "usage", quantity: 1 } },
    ]);
  });
});
