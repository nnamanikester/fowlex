// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MoveFlow } from "./move-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const FEED = { id: "i1", name: "Starter feed", unit: "bag" as const, onHand: 30, avgCostKobo: 1_850_000 };

let sent: { url: string; body: Record<string, unknown> }[];
let answer: () => Response;
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  answer = () => new Response(JSON.stringify({ id: "t1" }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const show = (farms = [{ id: "f2", name: "South site" }], item = FEED) => {
  const onSaved = vi.fn();
  render(<MoveFlow item={item} farms={farms} today={TODAY} onClose={vi.fn()} onSaved={onSaved} />);
  return { onSaved };
};

describe("moving stock to another farm", () => {
  it("doesn't ask which farm when there's one other, and keeps notes and another day under More detail", async () => {
    const { onSaved } = show();
    expect(screen.getByRole("heading", { name: "How many bags are going to South site?" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Say how many to move.")).toBeTruthy();
    // Never more than the store has.
    fireEvent.change(screen.getByLabelText("Bags to move"), { target: { value: "31" } });
    expect((screen.getByLabelText("Bags to move") as HTMLInputElement).value).toBe("30");
    fireEvent.change(screen.getByLabelText("Bags to move"), { target: { value: "4" } });
    tap(/Next/);
    tap("More detail");
    fireEvent.change(screen.getByLabelText("Moved on"), { target: { value: "2026-12-08" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "For the new house" } });
    expect(
      screen.getByText(/^Move 4 bags of Starter feed to South site on 8 Dec, about ₦74,000 of stock/),
    ).toBeTruthy();
    tap("Move it");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0].body).toMatchObject({
      itemId: "i1",
      toFarmId: "f2",
      quantity: 4,
      date: "2026-12-08",
      notes: "For the new house",
    });
    // Sent once, with its own id, so a resend moves it once.
    expect(typeof sent[0].body.requestId).toBe("string");
  });

  it("goes back to how many when the farm refuses it", async () => {
    answer = () =>
      new Response(
        JSON.stringify({
          error: { code: "invalid_transfer", message: "Only 3 bags in store to move.", field: "quantity" },
        }),
        { status: 400 },
      );
    show();
    fireEvent.change(screen.getByLabelText("Bags to move"), { target: { value: "4" } });
    tap(/Next/);
    tap("Move it");
    expect(await screen.findByText("Only 3 bags in store to move.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "How many bags are going to South site?" })).toBeTruthy();
  });

  it("with no signal, keeps the move on the phone to send later", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    show([
      { id: "f2", name: "South site" },
      { id: "f3", name: "East site" },
    ]);
    tap(/East site/);
    tap("Back");
    expect(screen.getByRole("button", { name: /East site/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/East site/);
    fireEvent.change(screen.getByLabelText("Bags to move"), { target: { value: "2" } });
    tap(/Next/);
    tap("Move it");
    expect(await screen.findByText("Saved on this phone")).toBeTruthy();
    expect(sent).toHaveLength(0);
    const kept = JSON.parse(window.localStorage.getItem("fowlex_outbox") ?? "[]") as { url: string; body: unknown }[];
    expect(kept).toMatchObject([{ url: "/api/inventory/transfers", body: { toFarmId: "f3", quantity: 2 } }]);
  });

  it("says when there's nothing in store to move", () => {
    show(undefined, { ...FEED, onHand: 0 });
    tap(/Next/);
    expect(screen.getByText("There's none in store to move.")).toBeTruthy();
  });
});
