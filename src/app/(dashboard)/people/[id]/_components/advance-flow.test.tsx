// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdvanceFlow } from "./advance-flow";
import type { EmployeeView } from "@/lib/people/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const ID = "e".repeat(24);
const ADE: EmployeeView = {
  id: ID,
  version: 0,
  name: "Ade Bello",
  job: "Farm hand",
  phone: "",
  email: "",
  address: "",
  nextOfKinName: "",
  nextOfKinPhone: "",
  startDate: "2026-01-05",
  payType: "monthly",
  rateKobo: 6_000_000,
  batchIds: [],
  notes: "",
  status: "active",
  leftOn: null,
  bank: null,
  hasLogin: false,
};
const BANK = {
  bankCode: "058",
  bankName: "GTBank",
  accountNumber: "0123456781",
  accountName: "ADE BELLO",
  payable: true,
};

let sent: Record<string, unknown>[] = [];
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push(body);
      return new Response(JSON.stringify({ id: "a1", ...body, expense: null }), { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
function show(over: Partial<React.ComponentProps<typeof AdvanceFlow>> = {}) {
  const calls = { onClose: vi.fn(), onSaved: vi.fn() };
  render(<AdvanceFlow employee={ADE} today="2026-12-07" canSend={false} {...calls} {...over} />);
  return calls;
}

describe("giving an advance", () => {
  it("asks four questions (how much, how, over how long, from when) and saves the sentence", async () => {
    const calls = show();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(heading("How much is Ade's advance?")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Enter how much.");
    fireEvent.change(screen.getByLabelText("How much"), { target: { value: "20000" } });
    tap(/Next/);
    expect(heading("How did Ade get it?")).toBeTruthy();
    // No bank account: nothing to send through Paystack.
    expect(screen.queryByRole("button", { name: /Paystack/ })).toBeNull();
    tap(/^Cash/);
    expect(heading("Paid back over how many months?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /2 months.*₦10,000 a month/ })).toBeTruthy();
    tap(/^2 months/);
    expect(heading("From which month's pay?")).toBeTruthy();
    tap(/^January's pay/);
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect(
      screen.getByText(
        "Ade Bello got ₦20,000 today, in cash. ₦10,000 comes out of each month's pay, January to February.",
      ),
    ).toBeTruthy();
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText(/What it's for/), { target: { value: "School fees" } });
    tap(/^Save/);
    await vi.waitFor(() => expect(calls.onSaved).toHaveBeenCalledOnce());
    expect(sent[0]).toEqual({
      employeeId: ID,
      date: "2026-12-07",
      amountKobo: 2_000_000,
      months: 2,
      firstPeriod: "2027-01",
      reason: "School fees",
      paidBy: "cash",
      // Made on the phone, so a resend (or one kept with no signal) is the same advance.
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      requestId: expect.any(String),
    });
  });

  it("marks the usual way, and offers Paystack only when it can send to their checked account", async () => {
    window.localStorage.setItem("fowlex.advance.method", "transfer");
    show({ employee: { ...ADE, bank: BANK }, canSend: true });
    fireEvent.change(screen.getByLabelText("How much"), { target: { value: "15000" } });
    tap(/Next/);
    expect(screen.getByRole("button", { name: /^Transfer.*Usually this/ })).toBeTruthy();
    tap(/Send it now with Paystack/);
    tap(/^1 month/);
    tap(/^December's pay/);
    expect(
      screen.getByText(
        "Send Ade Bello ₦15,000 through Paystack, from the wallet. All of it comes out of December's pay.",
      ),
    ).toBeTruthy();
    tap(/Next: send ₦15,000/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ paidBy: "paystack", amountKobo: 1_500_000, months: 1, firstPeriod: "2026-12" });
  });

  it("never offers Paystack without online payments, even with a bank account", () => {
    show({ employee: { ...ADE, bank: BANK }, canSend: false });
    fireEvent.change(screen.getByLabelText("How much"), { target: { value: "15000" } });
    tap(/Next/);
    expect(screen.queryByRole("button", { name: /Paystack/ })).toBeNull();
  });

  it("goes back keeping every answer", () => {
    show();
    fireEvent.change(screen.getByLabelText("How much"), { target: { value: "9000" } });
    tap(/Next/);
    tap(/^Transfer/);
    tap(/^3 months/);
    tap("Back");
    expect(screen.getByRole("button", { name: /^3 months/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    expect(screen.getByRole("button", { name: /^Transfer/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    expect((screen.getByLabelText("How much") as HTMLInputElement).value).toMatch(/9,000/);
  });
});
