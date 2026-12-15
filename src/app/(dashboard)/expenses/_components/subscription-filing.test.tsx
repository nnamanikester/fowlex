// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SubscriptionFiling } from "./subscription-filing";
import type { ExpenseView } from "@/lib/expenses/service";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EXPENSE = {
  id: "e1",
  version: 0,
  category: "software-subscription",
  farmId: null,
  amountKobo: 2_687_500,
  fromSubscription: true,
} as unknown as ExpenseView;
const CATEGORIES = [
  {
    key: "software-subscription",
    name: "Software subscription",
    monthlyBudgetKobo: null,
    builtIn: false,
    archived: false,
  },
  { key: "utilities", name: "Power and water", monthlyBudgetKobo: null, builtIn: true, archived: false },
  { key: "old", name: "Old", monthlyBudgetKobo: null, builtIn: false, archived: true },
];
const FARMS = [
  { id: "f1", name: "Home farm" },
  { id: "f2", name: "River farm" },
] as never;

describe("filing the payment to Fowlex", () => {
  it("changes its category and farm, and sends them with the version", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ...EXPENSE, category: "utilities", farmId: "f2", version: 1 }));
      }),
    );
    const onSaved = vi.fn();
    render(<SubscriptionFiling expense={EXPENSE} categories={CATEGORIES} farms={FARMS} onSaved={onSaved} />);
    expect(screen.queryByRole("option", { name: "Old" })).toBeNull();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "utilities" } });
    fireEvent.change(screen.getByLabelText("Charged to"), { target: { value: "f2" } });
    fireEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ category: "utilities" })));
    expect(sent).toEqual([{ category: "utilities", farmId: "f2", version: 0 }]);
  });

  it("with one farm, no farm choice; a refusal says why", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "stale", message: "Someone changed this expense." } }), {
            status: 409,
          }),
      ),
    );
    render(<SubscriptionFiling expense={EXPENSE} categories={CATEGORIES} farms={[]} onSaved={vi.fn()} />);
    expect(screen.queryByLabelText("Charged to")).toBeNull();
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "utilities" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Someone changed this expense.")).toBeTruthy();
  });
});
