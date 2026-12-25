// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fixSteps, MoneyCheck } from "./money-check";
import type { Gap } from "@/lib/money-check/rules";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const SHORT: Gap = {
  key: "short:m1",
  kind: "short",
  title: "Amprolium",
  detail: "4 sachets used that the store never had.",
  date: "2026-12-20",
  amountKobo: null,
  quantity: 4,
  unit: "sachet",
  unitCostKobo: null,
  href: null,
};
const FEE: Gap = {
  key: "paystack:t1",
  kind: "paystack",
  title: "Transfer fee",
  detail: "Taken by Paystack on 20 Dec.",
  date: "2026-12-20",
  amountKobo: 5_000,
  href: null,
};
const CATEGORIES = [
  { key: "bank-charges", name: "Bank charges" },
  { key: "vet", name: "Vet" },
];

function server() {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response("{}");
    }),
  );
  return sent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("putting the money check right", () => {
  it("asks only what isn't known", () => {
    expect(fixSteps(SHORT)).toEqual(["cost", "paid", "day", "check"]);
    expect(fixSteps({ ...SHORT, kind: "opening", unitCostKobo: 50_000 })).toEqual(["paid", "check"]);
    expect(fixSteps({ ...SHORT, kind: "cocks" })).toEqual(["cock", "paid", "check"]);
    expect(fixSteps(FEE)).toEqual(["for", "details", "check"]);
  });

  it("records stock that ran short: what one cost, how it was paid, the day, then the sentence", async () => {
    const sent = server();
    render(<MoneyCheck gaps={[SHORT]} today="2026-12-25" categories={CATEGORIES} />);
    fireEvent.click(screen.getByRole("button", { name: "Put Amprolium right" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Step 1 of 4")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(await within(sheet).findByText("Enter what one cost.")).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText("Cost per sachet"), { target: { value: "1500" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(within(sheet).getByRole("button", { name: /^Cash/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet).getByRole("button", { name: /^Still owed/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Yesterday/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Record ₦6,000.00 in spending for Amprolium, still owed, bought 24 Dec.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Record in spending" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toEqual([{ key: "short:m1", paidBy: "later", unitCostKobo: 150_000, date: "2026-12-24" }]);
  });

  it("files money Paystack took under what it was for, bank charges usually", async () => {
    const sent = server();
    render(<MoneyCheck gaps={[FEE]} today="2026-12-25" categories={CATEGORIES} />);
    fireEvent.click(screen.getByRole("button", { name: "Put Transfer fee right" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("button", { name: /Bank charges/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet).getByRole("button", { name: /Bank charges/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Record ₦50.00 in spending for Transfer fee, as bank charges.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Record in spending" }));
    await waitFor(() =>
      expect(sent).toEqual([{ key: "paystack:t1", paidBy: "cash", category: "bank-charges", description: "" }]),
    );
  });
});
