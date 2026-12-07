// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreCount } from "./store-count";

let sent: Record<string, unknown>[] = [];
let answer: () => Promise<Response>;
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  answer = async () => new Response(JSON.stringify({ id: "c".repeat(24) }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const items = [
  { id: "a".repeat(24), name: "Starter feed", unit: "bag" },
  { id: "b".repeat(24), name: "Virkon S", unit: "sachet" },
  { id: "d".repeat(24), name: "Diesel", unit: "litre" },
];
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

describe("counting the store", () => {
  it("counts one thing a screen, bags as full ones and the open one, skips what can't be counted, then sends", async () => {
    render(<StoreCount items={items} today="2026-12-07" canCheck={false} />);
    expect(heading("Count the store")).toBeTruthy();
    expect(screen.getByText("3 things to count, one at a time. Count what's really there.")).toBeTruthy();
    tap(/Start counting/);

    expect(heading("How many bags of Starter feed?")).toBeTruthy();
    expect(screen.getByText("Thing 1 of 3")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full bags"), { target: { value: "12" } });
    const open = screen.getByRole("slider", { name: "How full is the open bag of Starter feed?" });
    expect(open.getAttribute("aria-valuetext")).toBe("No open bag");
    for (let i = 0; i < 6; i++) fireEvent.keyDown(open, { key: "ArrowUp" });
    expect(open.getAttribute("aria-valuetext")).toBe("⅜ of a bag");
    tap(/^Next/);

    expect(heading("How many sachets of Virkon S?")).toBeTruthy();
    // Nothing there: Next counts it as 0.
    tap(/^Next/);
    expect(heading("How many litres of Diesel?")).toBeTruthy();
    tap("I can't count it now");

    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.getByText("12⅜ bags")).toBeTruthy();
    expect(screen.getByText("0 sachets")).toBeTruthy();
    expect(screen.getByText("Not counted")).toBeTruthy();
    // Back to change one, keeping what was counted.
    tap("Back");
    tap("Back");
    expect((screen.getByLabelText("Sachets") as HTMLInputElement).value).toBe("0");
    tap("One more sachet");
    tap(/^Next/);
    tap("I can't count it now");
    tap(/Send the count/);
    expect(await screen.findByRole("heading", { name: "Count sent" })).toBeTruthy();
    expect(screen.getByText("A manager will check it and put the stock right.")).toBeTruthy();
    expect(sent[0]).toMatchObject({
      date: "2026-12-07",
      lines: [
        { itemId: items[0].id, counted: 12.375 },
        { itemId: items[1].id, counted: 1 },
      ],
    });
    expect(typeof sent[0].requestId).toBe("string");
  });

  it("sends nothing with nothing counted, and points a manager to check it", async () => {
    render(<StoreCount items={items.slice(0, 1)} today="2026-12-07" canCheck />);
    tap(/Start counting/);
    tap("I can't count it now");
    tap(/Send the count/);
    expect(screen.getByRole("alert").textContent).toBe("Count at least one thing before sending.");
    expect(sent).toHaveLength(0);
    tap("Back");
    fireEvent.change(screen.getByLabelText("Full bags"), { target: { value: "2" } });
    tap(/^Next/);
    tap(/Send the count/);
    expect(await screen.findByRole("link", { name: "Check it now" })).toBeTruthy();
  });

  it("keeps the count on the phone with no signal, and says a refusal", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    render(<StoreCount items={items.slice(1, 2)} today="2026-12-07" canCheck={false} />);
    tap(/Start counting/);
    tap(/^Next/);
    tap(/Send the count/);
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    cleanup();

    answer = async () =>
      new Response(JSON.stringify({ error: { code: "invalid_count", message: "Count things in your store." } }), {
        status: 400,
      });
    render(<StoreCount items={items.slice(1, 2)} today="2026-12-07" canCheck={false} />);
    tap(/Start counting/);
    tap(/^Next/);
    tap(/Send the count/);
    expect(await screen.findByText("Count things in your store.")).toBeTruthy();
  });

  it("says so when the store is empty", () => {
    render(<StoreCount items={[]} today="2026-12-07" canCheck={false} />);
    expect(screen.getByText("Nothing in the store to count")).toBeTruthy();
  });
});
