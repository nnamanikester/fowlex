// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CountsToCheck } from "./counts-to-check";
import type { CountView } from "@/lib/inventory/counts";

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams("view=stock"),
}));
const paged = (rows: CountView[], total = rows.length) => ({ rows, total, page: 1, size: 10 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const count: CountView = {
  id: "c".repeat(24),
  version: 0,
  date: "2026-12-07",
  countedByName: "Tunde",
  status: "waiting",
  lines: [
    { itemId: "a".repeat(24), name: "Starter feed", unit: "bag", counted: 8.375, expected: 10, difference: -1.625 },
    { itemId: "b".repeat(24), name: "Wood shavings", unit: "bag", counted: 6, expected: 4, difference: 2 },
    { itemId: "d".repeat(24), name: "Virkon S", unit: "sachet", counted: 7, expected: 6, difference: 1 },
    { itemId: "e".repeat(24), name: "Diesel", unit: "litre", counted: 20, expected: 20, difference: 0 },
  ],
};

function stub(status = 200, body: unknown = { ...count, status: "applied" }) {
  const sent: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status });
    }),
  );
  return sent;
}

describe("store counts to check", () => {
  it("says nothing with none waiting", () => {
    const { container } = render(<CountsToCheck counts={paged([])} />);
    expect(container.textContent).toBe("");
  });

  it("lists who counted and what differs, and puts the stock right with where each extra came from", async () => {
    const sent = stub();
    render(<CountsToCheck counts={paged([count])} />);
    expect(screen.getByText("Tunde counted 4 things on 7 Dec 2026")).toBeTruthy();
    expect(screen.getByText("3 differ from what Fowlex has")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));

    expect(screen.getByText("Counted 8⅜ bags; Fowlex had 10 bags.")).toBeTruthy();
    expect(screen.getByText("1⅝ bags missing: it comes off stock.")).toBeTruthy();
    expect(screen.getByText("2 bags more than expected.")).toBeTruthy();
    expect(screen.getByText("1 other thing matches what Fowlex has.")).toBeTruthy();
    // The shavings were bought at ₦3,000 a bag, still owed; the Virkon was miscounted.
    fireEvent.change(screen.getByLabelText("What one bag cost"), { target: { value: "3000" } });
    expect(screen.getByText("₦6,000.00 goes into spending.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("radio", { name: "Still owed" })[0]);
    fireEvent.click(screen.getAllByRole("radio", { name: "Miscounted before" })[1]);
    expect(screen.getByText("The stock is put right with no spending.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Put the stock right/ }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toEqual({
      url: `/api/inventory/counts/${count.id}/apply`,
      body: {
        version: 0,
        extras: {
          ["b".repeat(24)]: { extra: "bought", unitCostKobo: 300_000, paidBy: "later" },
          ["d".repeat(24)]: { extra: "miscounted", unitCostKobo: null, paidBy: "cash" },
        },
      },
    });
  });

  it("shows a refusal on the thing it's about, and throws a count away", async () => {
    stub(400, { error: { code: "invalid_count", message: "Enter what one cost.", field: `extras.${"b".repeat(24)}` } });
    render(<CountsToCheck counts={paged([count])} />);
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));
    fireEvent.click(screen.getByRole("button", { name: /Put the stock right/ }));
    expect((await screen.findAllByText("Enter what one cost.")).length).toBeGreaterThan(0);

    const sent = stub(204);
    fireEvent.click(screen.getByRole("button", { name: /Throw this count away/ }));
    await waitFor(() => expect(sent[0]?.url).toBe(`/api/inventory/counts/${count.id}/discard`));
  });

  it("says none as 0, not mid-sentence words", () => {
    render(
      <CountsToCheck
        counts={paged([
          {
            ...count,
            lines: [
              { itemId: "f".repeat(24), name: "Wood shavings", unit: "bag", counted: 2, expected: 0, difference: 2 },
            ],
          },
        ])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));
    expect(screen.getByText("Counted 2 bags; Fowlex had 0 bags.")).toBeTruthy();
  });

  it("pages the counts in the address, keeping the stock view", () => {
    render(<CountsToCheck counts={paged([count], 23)} param="counts-f1" />);
    expect(screen.getByText("1–10")).toBeTruthy();
    expect(screen.getByText("23")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenCalledWith("/inventory?view=stock&counts-f1=2", { scroll: false });
  });

  it("marks a count that matches as checked", async () => {
    stub();
    const matching = { ...count, lines: [count.lines[3]] };
    render(<CountsToCheck counts={paged([matching])} />);
    expect(screen.getByText("Everything matches")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /counted 1 thing/ }));
    expect(screen.getByText("Everything counted matches what Fowlex has. Nothing to change.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Mark as checked/ })).toBeTruthy();
  });
});
