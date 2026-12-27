// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { asOfWords } from "./as-of";
import { NeedsSignal } from "./needs-signal";
import { About, OnThisPhone, useWaiting } from "./on-this-phone";
import { useChoices } from "./use-choices";
import { type Outgoing, enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { choicesKey, keepSnapshot } from "@/lib/offline/snapshots";
import { newPhone } from "@/test/outbox";

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};

beforeEach(() => {
  newPhone();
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

describe("as of", () => {
  it("says the time today, and the day too before that", () => {
    const now = new Date(2026, 11, 27, 15, 0);
    expect(asOfWords(new Date(2026, 11, 27, 9, 14).toISOString(), now)).toBe("As of 09:14");
    expect(asOfWords(new Date(2026, 11, 3, 18, 5).toISOString(), now)).toBe("As of 3 Dec, 18:05");
  });
});

describe("needs a signal", () => {
  it("is the button as it is with a signal, and calmly disabled with why and what instead without", () => {
    const view = () => (
      <NeedsSignal
        reason="Paying through Paystack needs a signal."
        instead={<button type="button">Save it as owed</button>}
      >
        {(disabled) => (
          <button type="button" disabled={disabled}>
            Pay now
          </button>
        )}
      </NeedsSignal>
    );
    const { rerender } = render(view());
    expect(screen.getByRole("button", { name: "Pay now" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Needs a signal.")).toBeTruthy();
    expect(screen.getByText(/Paying through Paystack needs a signal\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save it as owed" })).toBeTruthy();
    act(() => setOnline(true));
    rerender(view());
    expect(screen.getByRole("button", { name: "Pay now" }).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText("Needs a signal.")).toBeNull();
  });
});

describe("on this phone", () => {
  it("lists the saves waiting for a list, and marks totals as about", async () => {
    const { result } = renderHook(() => useWaiting("/api/expenses"));
    const save = (n: number, url: string) => ({
      requestId: `req-000${n}-abcd`,
      url,
      body: {},
      label: `Save ${n}`,
      savedAt: "2026-12-27T09:00:00Z",
    });
    act(() => {
      enqueue(save(1, "/api/expenses"));
      enqueue(save(2, "/api/sales/quick"));
    });
    expect(result.current.map((q) => q.label)).toEqual(["Save 1"]);
    const { result: sales } = renderHook(() =>
      useWaiting(React.useCallback((q: Outgoing) => q.url.startsWith("/api/sales"), [])),
    );
    expect(sales.current.map((q) => q.label)).toEqual(["Save 2"]);

    render(
      <>
        <OnThisPhone />
        <p data-testid="birds">
          <About waiting>1,940</About>
        </p>
        <p data-testid="bags">
          <About waiting={false}>12</About>
        </p>
      </>,
    );
    expect(screen.getByText("On this phone")).toBeTruthy();
    expect(screen.getByTestId("birds").textContent).toBe("about 1,940");
    expect(screen.getByTestId("bags").textContent).toBe("12");
  });
});

describe("what forms choose from", () => {
  it("reads the farm's choices from the phone", async () => {
    await keepSnapshot(
      choicesKey("farm-1"),
      { customers: [{ id: "c1", name: "The Grill" }] },
      { takenAt: "2026-12-27T09:00:00Z" },
    );
    const { result } = renderHook(() => useChoices());
    await waitFor(() =>
      expect(result.current).toEqual({
        data: { customers: [{ id: "c1", name: "The Grill" }] },
        takenAt: "2026-12-27T09:00:00Z",
      }),
    );
  });
});
