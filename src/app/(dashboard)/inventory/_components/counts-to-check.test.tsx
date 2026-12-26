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
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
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
    {
      itemId: "a".repeat(24),
      name: "Starter feed",
      unit: "bag",
      counted: 8.375,
      expected: 10,
      difference: -1.625,
      applied: false,
    },
    {
      itemId: "b".repeat(24),
      name: "Wood shavings",
      unit: "bag",
      counted: 6,
      expected: 4,
      difference: 2,
      applied: false,
    },
    {
      itemId: "d".repeat(24),
      name: "Virkon S",
      unit: "sachet",
      counted: 7,
      expected: 6,
      difference: 1,
      applied: false,
    },
    { itemId: "e".repeat(24), name: "Diesel", unit: "litre", counted: 20, expected: 20, difference: 0, applied: false },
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

  it("says what a count already took off as used, and checks only what's over", async () => {
    const sent = stub();
    const taken: CountView = {
      ...count,
      lines: count.lines.map((l) => (l.difference <= 0 ? { ...l, applied: true } : l)),
    };
    render(<CountsToCheck counts={paged([taken])} today="2026-12-24" />);
    expect(screen.getByText("2 differ from what the store shows")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));
    expect(screen.getByText("Already taken off stock as used: Starter feed, 1⅝ bags.")).toBeTruthy();
    expect(screen.queryByText("1⅝ bags missing: it comes off stock.")).toBeNull();
    // Thrown away, what it took off goes back.
    tap(/^Throw this count away/);
    expect(screen.getByText("Throw away Tunde's count of 7 Dec. What it took off stock goes back.")).toBeTruthy();
    tap(/Throw it away|Save|Throw/);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].url).toBe(`/api/inventory/counts/${count.id}/discard`);
  });

  it("lists who counted and what differs, and puts the stock right asking where each extra came from", async () => {
    const sent = stub();
    const { rerender } = render(<CountsToCheck counts={paged([count])} today="2026-12-24" />);
    expect(screen.getByText("Tunde counted 4 things on 7 Dec 2026")).toBeTruthy();
    expect(screen.getByText("3 differ from what the store shows")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));

    expect(screen.getByRole("heading", { name: "Tunde counted 4 things on 7 Dec 2026" })).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    expect(screen.getByText("Counted 8⅜ bags; the store showed 10 bags.")).toBeTruthy();
    expect(screen.getByText("1⅝ bags missing: it comes off stock.")).toBeTruthy();
    expect(screen.getByText("2 bags more than the store showed.")).toBeTruthy();
    expect(screen.getByText("1 other thing matches what the store shows.")).toBeTruthy();
    tap(/^Put the stock right/);

    // The shavings were bought for ₦6,000 in all, still owed; the Virkon was miscounted.
    expect(screen.getByRole("heading", { name: /^2 bags more Wood shavings than the store showed/ })).toBeTruthy();
    tap(/^Bought, and not recorded/);
    expect(screen.getByRole("heading", { name: "What did the 2 bags of Wood shavings cost in all?" })).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Type what it all cost.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "6000" } });
    tap(/Next/);
    tap(/^Still owed/);
    expect(
      screen.getByRole("heading", { name: /^1 sachet more Virkon S than the store showed. Where did it come from/ }),
    ).toBeTruthy();
    tap(/^Miscounted before/);
    expect(screen.getByText("Step 6 of 6")).toBeTruthy();
    expect(
      screen.getByText(
        /^Put the stock right from Tunde's count of 7 Dec: Starter feed down about 1¾ bags, used; Wood shavings up 2 bags, bought for ₦6,000, still owed; Virkon S up 1 sachet, miscounted before\.$/,
      ),
    ).toBeTruthy();
    tap(/Put the stock right/);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toEqual({
      url: `/api/inventory/counts/${count.id}/apply`,
      body: {
        version: 0,
        extras: {
          ["b".repeat(24)]: { extra: "bought", totalKobo: 600_000, paidBy: "later" },
          ["d".repeat(24)]: { extra: "miscounted" },
        },
      },
    });
    expect(screen.getByText("The stock is put right from the count.")).toBeTruthy();
    // The page refreshes without it: what was done still shows until closed.
    rerender(<CountsToCheck counts={paged([])} today="2026-12-24" />);
    expect(screen.getByText("The stock is put right from the count.")).toBeTruthy();
    tap("Done");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes back to the thing a refusal is about, and throws a count away", async () => {
    stub(400, { error: { code: "invalid_count", message: "Enter what it cost.", field: `extras.${"b".repeat(24)}` } });
    render(<CountsToCheck counts={paged([count])} today="2026-12-24" />);
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));
    tap(/^Put the stock right/);
    tap(/^Bought, and not recorded/);
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "1" } });
    tap(/Next/);
    tap(/^Paid in cash/);
    tap(/^Miscounted before/);
    tap(/Put the stock right/);
    expect(await screen.findByText("Enter what it cost.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^2 bags more Wood shavings/ })).toBeTruthy();

    const sent = stub(204);
    tap("Back");
    tap(/^Throw this count away/);
    expect(screen.getByText("Throw away Tunde's count of 7 Dec. Nothing in stock changes.")).toBeTruthy();
    tap("Throw it away");
    await waitFor(() => expect(sent[0]?.url).toBe(`/api/inventory/counts/${count.id}/discard`));
    expect(await screen.findByText("Count thrown away. Nothing in stock changed.")).toBeTruthy();
  });

  it("says none as 0, not mid-sentence words", () => {
    render(
      <CountsToCheck
        counts={paged([
          {
            ...count,
            lines: [
              {
                itemId: "f".repeat(24),
                name: "Wood shavings",
                unit: "bag",
                counted: 2,
                expected: 0,
                difference: 2,
                applied: false,
              },
            ],
          },
        ])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Tunde counted/ }));
    expect(screen.getByText("Counted 2 bags; the store showed 0 bags.")).toBeTruthy();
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
    render(<CountsToCheck counts={paged([matching])} today="2026-12-24" />);
    expect(screen.getByText("Everything matches")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /counted 1 thing/ }));
    expect(screen.getByText("Everything counted matches what the store shows. Nothing to change.")).toBeTruthy();
    tap(/^Mark it as checked/);
    expect(screen.getByText(/count of 7 Dec matches what the store shows. Nothing in stock changes\./)).toBeTruthy();
    tap("Mark as checked");
    expect(await screen.findByText("Count checked.")).toBeTruthy();
  });
});
