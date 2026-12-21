// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WithdrawSection } from "./withdraw-section";
import { CanChangeProvider } from "@/lib/read-only";
import type { WithdrawalView, WithdrawPanel } from "@/lib/wallets/withdrawals";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => "/wallet",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.search = "";
  nav.replace.mockReset();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const RULES = {
  countryCode: "NG",
  currency: "NGN",
  minMinor: 100_000,
  maxPerWithdrawalMinor: 500_000_000,
  maxPerDayMinor: 1_000_000_000,
  reviewAboveMinor: 200_000_000,
  maxPerHour: 3,
};
const WITHDRAWAL: WithdrawalView = {
  id: "w1",
  reference: "fwx-wd-1",
  amountKobo: 6_000_000,
  currency: "NGN",
  charges: { paystackFee: 5_000, fowlexCharge: 0, total: 6_005_000 },
  status: "approval",
  requestedBy: { id: "u2", name: "Bola" },
  bank: { bankName: "GTBank", accountNumber: "••••6781", accountName: "CHIOMA EZE" },
  approval: { expiresAt: "2026-12-16T09:00:00.000Z", byName: null },
  reviewReasons: [],
  decision: null,
  failure: "",
  createdAt: "2026-12-15T09:00:00.000Z",
  settledAt: null,
};
const PANEL: WithdrawPanel = {
  currency: "NGN",
  availableKobo: 50_000_000,
  can: { withdraw: true, manage: true },
  bank: { bankName: "GTBank", accountNumber: "••••6781", accountName: "CHIOMA EZE", setByName: "Ada" },
  bankReadyAt: null,
  pin: { set: true, lockedUntil: null },
  frozen: null,
  financeMayWithdraw: false,
  approvalAboveKobo: 5_000_000,
  rules: RULES,
  waiting: [{ ...WITHDRAWAL, canApprove: true }],
  withdrawals: {
    rows: [
      { ...WITHDRAWAL, canApprove: true },
      { ...WITHDRAWAL, id: "w0", status: "success", canApprove: false },
    ],
    total: 2,
    page: 1,
    size: 20,
  },
};
const NONE: WithdrawPanel["withdrawals"] = { rows: [], total: 0, page: 1, size: 20 };
const CHARGES = {
  kind: "payout",
  currency: "NGN",
  amount: 2_000_000,
  paystackFee: 2_500,
  fowlexCharge: 0,
  net: 2_000_000,
  total: 2_002_500,
  lines: [
    { key: "amount", label: "Amount", amount: 2_000_000 },
    { key: "paystack", label: "Paystack's transfer fee", amount: 2_500 },
    { key: "total", label: "Total", amount: 2_002_500 },
  ],
};

function server(panel: WithdrawPanel = PANEL, answers: Record<string, unknown> = {}) {
  const sent: { path: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) });
      if (path.startsWith("/api/wallet/withdrawals/preview")) return Response.json({ charges: CHARGES, enough: true });
      if (path === "/api/wallet/code") return Response.json({ sentTo: "a•••@farm.ng", minutes: 10 });
      const answer = answers[`${init?.method ?? "GET"} ${path}`];
      if (answer instanceof Response) return answer;
      return Response.json(answer ?? panel);
    }),
  );
  return sent;
}

const type = (label: string | RegExp, value: string, within_: HTMLElement = document.body) =>
  fireEvent.change(within(within_).getByLabelText(label), { target: { value } });

describe("withdrawing from the wallet", () => {
  it("asks for the PIN and a code, sends one key, and a second tap sends nothing more", async () => {
    const sent = server(PANEL, { "POST /api/wallet/withdrawals": { ...WITHDRAWAL, status: "review" } });
    render(<WithdrawSection />);
    fireEvent.click(await screen.findByRole("button", { name: /Withdraw/ }));
    const sheet = await screen.findByRole("dialog", { name: "Withdraw" });
    type("Amount", "20,000", sheet);
    expect(await within(sheet).findByText("₦20,025.00")).toBeTruthy();
    const go = within(sheet).getByRole("button", { name: /Withdraw ₦20,000.00/ });
    // Without the PIN and the code it says why instead.
    fireEvent.click(go);
    expect(within(sheet).getByText("Enter your PIN and the code from your email.")).toBeTruthy();
    type("Withdrawal PIN", "482915", sheet);
    fireEvent.click(within(sheet).getByRole("button", { name: /Email me a code/ }));
    expect(await within(sheet).findByText(/We emailed a code to a•••@farm.ng/)).toBeTruthy();
    type("Code from your email", "123 456", sheet);
    const ready = within(sheet).getByRole("button", { name: /Withdraw ₦20,000.00/ });
    fireEvent.click(ready);
    fireEvent.click(ready);
    expect(await screen.findByText(/Fowlex checks it first/)).toBeTruthy();
    const posts = sent.filter((s) => s.path === "/api/wallet/withdrawals" && s.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ amountKobo: 2_000_000, pin: "482915", code: "123456" });
    expect(String(posts[0].body.key)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(sent.find((s) => s.path === "/api/wallet/code")?.body).toEqual({ purpose: "withdraw" });
  });

  it("says why it can't withdraw yet: the bank's 48 hours, no PIN, frozen", async () => {
    server({ ...PANEL, bankReadyAt: "2026-12-17T09:00:00.000Z", withdrawals: NONE, waiting: [] });
    render(<WithdrawSection />);
    expect(await screen.findByText(/withdrawals start/, { selector: "p" })).toBeTruthy();
    cleanup();
    server({ ...PANEL, pin: { set: false, lockedUntil: null }, withdrawals: NONE, waiting: [] });
    render(<WithdrawSection />);
    expect(await screen.findByText("Set your withdrawal PIN first.", { selector: "p" })).toBeTruthy();
    cleanup();
    server({
      ...PANEL,
      frozen: "Fowlex has paused withdrawals for your business.",
      bank: null,
      withdrawals: NONE,
      waiting: [],
    });
    render(<WithdrawSection />);
    expect(await screen.findByText("Fowlex has paused withdrawals for your business.", { selector: "p" })).toBeTruthy();
    expect(screen.getByText("Not added yet.")).toBeTruthy();
  });

  it("another owner approves with their PIN and code, or declines", async () => {
    const sent = server(PANEL, { "POST /api/wallet/withdrawals/w1": { ...WITHDRAWAL, status: "success" } });
    render(<WithdrawSection />);
    const waiting = await screen.findByRole("region", { name: "Waiting for you" });
    expect(waiting.textContent).toContain("₦60,000.00");
    fireEvent.click(within(waiting).getByRole("button", { name: "Look and decide" }));
    const sheet = await screen.findByRole("dialog", { name: /Approve ₦60,000.00/ });
    type("Withdrawal PIN", "731942", sheet);
    type("Code from your email", "654321", sheet);
    fireEvent.click(within(sheet).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/wallet/withdrawals/w1")?.body).toEqual({
        decision: "approve",
        pin: "731942",
        code: "654321",
      }),
    );
    fireEvent.click(
      await within(await screen.findByRole("region", { name: "Waiting for you" })).findByRole("button", {
        name: "Look and decide",
      }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: /Approve/ })).getByRole("button", { name: "Decline" }),
    );
    await waitFor(() =>
      expect(sent.filter((s) => s.path === "/api/wallet/withdrawals/w1").at(-1)?.body).toEqual({ decision: "decline" }),
    );
  });

  it("an owner sets the PIN, and who may withdraw, with password and code", async () => {
    const sent = server(PANEL, { "POST /api/wallet/pin": { pinSet: true }, "PATCH /api/wallet/security": {} });
    render(<WithdrawSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset the PIN" }));
    const pin = await screen.findByRole("dialog", { name: "Reset your withdrawal PIN" });
    type("New PIN", "482915", pin);
    type("The PIN again", "482916", pin);
    expect(within(pin).getByText("The two PINs don't match.")).toBeTruthy();
    type("The PIN again", "482915", pin);
    type("Your password", "a long farm password", pin);
    type("Code from your email", "111222", pin);
    fireEvent.click(within(pin).getByRole("button", { name: "Save the PIN" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/wallet/pin")?.body).toEqual({
        pin: "482915",
        password: "a long farm password",
        code: "111222",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Change" }));
    const settings = await screen.findByRole("dialog", { name: "Who may withdraw" });
    fireEvent.click(within(settings).getByRole("switch", { name: "Finance may withdraw" }));
    type("Your password", "a long farm password", settings);
    type("Code from your email", "333444", settings);
    fireEvent.click(within(settings).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/wallet/security")?.body).toEqual({
        financeMayWithdraw: true,
        approvalAboveKobo: 5_000_000,
        password: "a long farm password",
        code: "333444",
      }),
    );
  });

  it("finance without permission sees the account but no Withdraw", async () => {
    server({ ...PANEL, can: { withdraw: false, manage: false }, withdrawals: NONE, waiting: [] });
    render(<WithdrawSection />);
    expect(await screen.findByText("CHIOMA EZE")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Withdraw/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Change the account/ })).toBeNull();
  });

  it("pages the withdrawals in the address, asking for the page it shows", async () => {
    nav.search = "view=all&withdrawals=2";
    const sent = server({
      ...PANEL,
      waiting: [],
      withdrawals: { ...PANEL.withdrawals, rows: [PANEL.withdrawals.rows[1]], total: 41, page: 2 },
    });
    render(<WithdrawSection />);
    expect(await screen.findByText("21–40")).toBeTruthy();
    expect(sent[0].path).toBe("/api/wallet/withdrawals?page=2");
    expect(screen.queryByRole("region", { name: "Waiting for you" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/wallet?view=all&withdrawals=3", { scroll: false });
  });
});

describe("while the business only reads", () => {
  it("still withdraws, approves and sets the PIN; the bank account waits", async () => {
    const blocked = vi.fn();
    server();
    render(
      <CanChangeProvider value={{ canChange: false, blocked }}>
        <WithdrawSection />
      </CanChangeProvider>,
    );
    const withdraw = await screen.findByRole("button", { name: /^Withdraw/ });
    expect(withdraw.getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("button", { name: "Look and decide" }).getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("button", { name: "Reset the PIN" }).getAttribute("aria-disabled")).toBeNull();
    const bank = screen.getByRole("button", { name: "Change the account" });
    expect(bank.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(bank);
    expect(blocked).toHaveBeenCalled();
    fireEvent.click(withdraw);
    const sheet = await screen.findByRole("dialog", { name: "Withdraw" });
    type("Amount", "20,000", sheet);
    // It asks for the PIN and the code, as ever: the read-only hint never comes up here.
    fireEvent.click(within(sheet).getByRole("button", { name: /Withdraw ₦20,000.00/ }));
    expect(within(sheet).getByText("Enter your PIN and the code from your email.")).toBeTruthy();
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it("adds its first bank account, so it can withdraw: the password and a code, as ever", async () => {
    const blocked = vi.fn();
    server(
      { ...PANEL, bank: null, withdrawals: NONE, waiting: [] },
      { "GET /api/banks": [{ code: "058", name: "GTBank" }] },
    );
    render(
      <CanChangeProvider value={{ canChange: false, blocked }}>
        <WithdrawSection />
      </CanChangeProvider>,
    );
    const add = await screen.findByRole("button", { name: "Add the account" });
    expect(add.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(add);
    const sheet = await screen.findByRole("dialog", { name: "Bank account for withdrawals" });
    const save = within(sheet).getAllByRole("button").at(-1)!;
    // Waiting for the account, the password and the code: not for the subscription.
    fireEvent.click(save);
    expect(blocked).not.toHaveBeenCalled();
    expect(within(sheet).getByText("Check the account, then enter your password and the code.")).toBeTruthy();
  });
});
