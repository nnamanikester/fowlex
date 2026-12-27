// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithQueries as render } from "@/test/query-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TreasuryBoard } from "./treasury-board";
import type { OwnWithdrawalView } from "@/lib/wallets/own-withdrawal";
import type { TreasuryView } from "@/lib/wallets/treasury";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/treasury",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.replace.mockReset();
});

const VIEW: TreasuryView = {
  mode: "test",
  paystack: "simulated",
  currency: "NGN",
  paystackKobo: 50_000_000,
  paystackError: null,
  platformKobo: 4_915_000,
  differenceKobo: 45_085_000,
  heldKobo: 4_915_000,
  oursKobo: 0,
  inFlightKobo: 0,
  reconcile: null,
  opening: null,
  syncedAt: null,
  funding: null,
  paystackLedger: [
    {
      id: "1",
      at: "2026-12-01T09:00:00Z",
      differenceKobo: 10_000_000,
      balanceKobo: 50_000_000,
      reason: "Balance top-up",
    },
  ],
  platformLedger: [
    {
      id: "l1",
      at: "2026-12-01T09:00:00Z",
      direction: "credit",
      amountKobo: 5_000_000,
      chargeKobo: 85_000,
      category: "payment",
      status: "success",
      purpose: "Payment for INV-2026-0001",
      reference: "fwx-pay-1",
    },
  ],
  waiting: [
    {
      kind: "top_up",
      id: "c1",
      reference: "fwx-top-1",
      businessId: "b1",
      businessName: "Green Acres",
      amountKobo: 500_000,
      about: "Top-up by transfer",
      status: "waiting",
      createdAt: "2026-12-01T09:00:00Z",
    },
  ],
  can: { open: true, change: true, testMoney: true, check: true },
};

const OWN: OwnWithdrawalView = {
  currency: "NGN",
  oursKobo: 12_500_000,
  setAsideKobo: 0,
  largestKobo: 12_495_000,
  bank: { bankName: "GTBank", accountNumber: "••••6785", accountName: "FOWLEX LTD", setByName: "Tola" },
  bankReadyAt: null,
  pinSet: true,
  can: true,
  withdrawals: {
    rows: [
      {
        id: "w1",
        amountKobo: 5_000_000,
        feeKobo: 2_500,
        status: "success",
        byName: "Tola",
        reason: "November earnings",
        failure: "",
        createdAt: "2026-12-01T09:00:00Z",
      },
    ],
    total: 1,
    page: 1,
    size: 5,
  },
};

type Sent = { path: string; method: string; body: Record<string, unknown> };
function server(answers: Record<string, unknown> = {}, refusals: Record<string, unknown> = {}) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ path, method, body: JSON.parse(String(init?.body ?? "{}")) });
      if (method !== "GET" && refusals[path]) return Response.json({ error: refusals[path] }, { status: 409 });
      return Response.json(answers[path] ?? (path === "/api/treasury/own" ? OWN : VIEW));
    }),
  );
  return sent;
}
const sheet = (name: string) => screen.getByRole("dialog", { name });
const fill = (where: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(where).getByLabelText(label), { target: { value } });

describe("the treasury overview (plan step 7.6)", () => {
  it("shows the balances, the difference in amber with Reconcile, what needs a look, and both ledgers", async () => {
    server({
      "/api/treasury": {
        ...VIEW,
        reconcile: {
          at: "2026-12-15T04:45:00Z",
          mode: "test",
          paystackKobo: 1,
          platformKobo: 1,
          differenceKobo: 0,
          matched: 3,
          ledgerMatches: true,
          differences: [],
        },
      },
    });
    render(<TreasuryBoard />);
    const balances = await screen.findByRole("region", { name: "Balances" });
    expect(within(balances).getByText("₦500,000.00")).toBeTruthy();
    expect(within(balances).getByText(/They don't match: Paystack has ₦450,850.00 more/)).toBeTruthy();
    const look = screen.getByRole("region", { name: "Needs a look" });
    expect(look.textContent).toContain("1 payment waiting for Paystack · ₦5,000.00");
    expect(look.textContent).toContain("everything matches");
    expect(screen.getByRole("region", { name: "Paystack's ledger" }).textContent).toContain("Balance top-up");
    expect(screen.getByRole("region", { name: "Platform wallet's ledger" }).textContent).toContain("₦49,150.00");

    // Reconcile opens its sheet.
    fireEvent.click(within(balances).getByRole("button", { name: "Reconcile" }));
    expect(within(sheet("Reconcile")).getByText("Matches")).toBeTruthy();
  });

  it("checks what's waiting, one or all, in its sheet, and says what each came to", async () => {
    const sent = server({
      "/api/treasury/check": { checked: [{ kind: "top_up", id: "c1", reference: "fwx-top-1", status: "paid" }] },
    });
    render(<TreasuryBoard />);
    fireEvent.click(await screen.findByRole("button", { name: /^Review: 1 payment waiting/ }));
    const waiting = sheet("Waiting for Paystack");
    expect(waiting.textContent).toContain("Green Acres");
    fireEvent.click(within(waiting).getByRole("button", { name: "Check fwx-top-1" }));
    expect(await within(waiting).findByText(/Paid: settled/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/treasury/check")?.body).toEqual({ kind: "top_up", id: "c1" });
    fireEvent.click(within(waiting).getByRole("button", { name: "Check all" }));
    await waitFor(() => expect(sent.filter((s) => s.path === "/api/treasury/check").at(-1)?.body).toEqual({}));
  });

  it("withdraws Fowlex's own money from its sheet, with the PIN, an authenticator code and a reason", async () => {
    const sent = server();
    render(<TreasuryBoard />);
    const card = await screen.findByRole("region", { name: "Fowlex's own money" });
    expect(await within(card).findByText("₦124,950.00")).toBeTruthy();
    expect(card.textContent).toContain("Goes to FOWLEX LTD, GTBank ••••6785.");
    expect(within(card).getByRole("list", { name: "Fowlex's withdrawals" }).textContent).toContain("November earnings");
    fireEvent.click(within(card).getByRole("button", { name: "Withdraw" }));
    const s = sheet("Withdraw Fowlex's money");
    fill(s, "Amount", "100000");
    fill(s, "Your withdrawal PIN", "482915");
    fill(s, "Authenticator code", "123 456");
    fill(s, "Why", "December earnings");
    fireEvent.click(within(s).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(sent.find((x) => x.path === "/api/treasury/own" && x.method === "POST")).toBeTruthy());
    const body = sent.find((x) => x.path === "/api/treasury/own" && x.method === "POST")!.body;
    expect(body).toMatchObject({ amountKobo: 10_000_000, pin: "482915", code: "123456", reason: "December earnings" });
    expect(String(body.key)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it("changes the accounts in their sheets, and says what's wrong", async () => {
    const sent = server(
      { "/api/treasury/funding": { funding: {} } },
      {
        "/api/treasury/own/bank": {
          code: "wrong_code",
          message: "That authenticator code isn't right.",
          field: "code",
        },
      },
    );
    render(<TreasuryBoard />);
    const accounts = await screen.findByRole("region", { name: "Accounts" });
    await within(accounts).findByText("FOWLEX LTD, GTBank ••••6785");

    fireEvent.click(within(accounts).getByRole("button", { name: "Change the company bank account" }));
    const bank = sheet("Change the company bank account");
    fill(bank, "Bank code", "058");
    fill(bank, "Account number", "0123456785");
    fill(bank, "Authenticator code", "111222");
    fill(bank, "Why", "Fowlex's new account");
    fireEvent.click(within(bank).getByRole("button", { name: "Save the account" }));
    expect(await within(bank).findByText("That authenticator code isn't right.")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/treasury/own/bank")?.body).toMatchObject({
      bankCode: "058",
      accountNumber: "0123456785",
      code: "111222",
      reason: "Fowlex's new account",
    });
    fireEvent.click(within(bank).getByRole("button", { name: "Cancel" }));

    fireEvent.click(within(accounts).getByRole("button", { name: "Change your withdrawal PIN" }));
    const pin = sheet("Reset your withdrawal PIN");
    fill(pin, "New PIN", "482915");
    fill(pin, "Your password", "a-long-staff-password");
    fill(pin, "Authenticator code", "333444");
    fireEvent.click(within(pin).getByRole("button", { name: "Save the PIN" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/own/pin")?.body).toEqual({
        pin: "482915",
        password: "a-long-staff-password",
        code: "333444",
      }),
    );

    fireEvent.click(within(accounts).getByRole("button", { name: "Change the funding account" }));
    const funding = sheet("Set the funding account");
    fill(funding, "Bank", "Wema Bank");
    fill(funding, "Account number", "0123456789");
    fill(funding, "Account name", "Fowlex");
    fill(funding, "Why", "From the Dashboard");
    fireEvent.click(within(funding).getByRole("button", { name: "Save the account" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/funding")?.body).toMatchObject({
        bankName: "Wema Bank",
        reason: "From the Dashboard",
      }),
    );
  });

  it("opens the wallets once, adds test money in test mode, and checks Paystack", async () => {
    const sent = server({ "/api/treasury/open": { mode: "test" } });
    render(<TreasuryBoard />);
    const accounts = await screen.findByRole("region", { name: "Accounts" });
    fireEvent.click(within(accounts).getByRole("button", { name: "Open the wallets" }));
    const opening = sheet("Open the wallets");
    fill(opening, "Why", "Go-live of wallets");
    fireEvent.click(within(opening).getByRole("button", { name: "Open the wallets" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/open")?.body).toEqual({ reason: "Go-live of wallets" }),
    );
    fireEvent.click(within(accounts).getByRole("button", { name: "Add test money" }));
    fireEvent.click(within(sheet("Add test money")).getByRole("button", { name: "Add test money" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/test-money")?.body).toEqual({ amountKobo: 5_000_000 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Check Paystack now" }));
    await waitFor(() => expect(sent.some((s) => s.path === "/api/treasury/sync")).toBe(true));
  });

  it("after opening, and without the right roles, shows what is and no actions", async () => {
    server({
      "/api/treasury": {
        ...VIEW,
        mode: "live",
        differenceKobo: 0,
        waiting: [],
        reconcile: {
          at: "2026-12-15T04:45:00Z",
          mode: "live",
          paystackKobo: 1,
          platformKobo: 1,
          differenceKobo: 0,
          matched: 0,
          ledgerMatches: false,
          differences: [],
        },
        opening: {
          at: "2026-12-01T09:00:00Z",
          byName: "Ada",
          paystackKobo: 50_000_000,
          businessId: "b1",
          businessKobo: 45_085_000,
        },
        funding: { bankName: "Wema Bank", accountNumber: "0123456789", accountName: "Fowlex" },
        can: { open: false, change: false, testMoney: false, check: false },
      },
      "/api/treasury/own": {
        ...OWN,
        can: false,
        bank: null,
        pinSet: false,
        withdrawals: { rows: [], total: 0, page: 1, size: 5 },
        oursKobo: -150_000,
      },
    });
    render(<TreasuryBoard />);
    const accounts = await screen.findByRole("region", { name: "Accounts" });
    expect(await within(accounts).findByText(/Opened .* by Ada/)).toBeTruthy();
    expect(within(accounts).getByText("0123456789")).toBeTruthy();
    expect(screen.getByText("They match")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Needs a look" }).textContent).toContain(
      "Nothing is waiting for Paystack",
    );
    expect(screen.getByRole("region", { name: "Needs a look" }).textContent).toContain("don't add up");
    const card = screen.getByRole("region", { name: "Fowlex's own money" });
    expect(await within(card).findByText("A loss, shown as it is.")).toBeTruthy();
    expect(card.textContent).toContain("No company bank account yet.");
    expect(within(card).queryByRole("button", { name: "Withdraw" })).toBeNull();
    for (const name of [
      "Change the company bank account",
      "Change the funding account",
      "Open the wallets",
      "Add test money",
    ])
      expect(within(accounts).queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reconcile" })).toBeNull();
  });

  it("pages Fowlex's withdrawals, keeping the page in the address", async () => {
    nav.query = "ownPage=2";
    const sent = server({
      "/api/treasury/own?page=2": { ...OWN, withdrawals: { ...OWN.withdrawals, total: 12, page: 2 } },
    });
    render(<TreasuryBoard />);
    const card = await screen.findByRole("region", { name: "Fowlex's own money" });
    expect(await within(card).findByText("6–10")).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/treasury/own?page=2")).toBe(true);
    fireEvent.click(within(card).getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/treasury?ownPage=3", { scroll: false });
    fireEvent.click(within(card).getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/treasury", { scroll: false });
  });

  it("explains why Withdraw waits, says when Paystack or the page can't answer", async () => {
    server({
      "/api/treasury": { ...VIEW, paystackKobo: null, differenceKobo: null, paystackError: "Paystack didn't answer." },
      "/api/treasury/own": { ...OWN, bankReadyAt: "2026-12-18T09:00:00Z" },
    });
    render(<TreasuryBoard />);
    const card = await screen.findByRole("region", { name: "Fowlex's own money" });
    await within(card).findByText("₦124,950.00");
    const withdraw = within(card).getByRole("button", { name: /Withdraw/ });
    expect(withdraw.getAttribute("aria-disabled")).toBe("true");
    expect(card.textContent).toContain("withdrawals start");
    expect(screen.getByRole("region", { name: "Balances" }).textContent).toContain("Paystack didn't answer");
    expect(screen.getByRole("region", { name: "Accounts" }).textContent).toMatch(/Withdrawals start/);
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path === "/api/treasury/own"
          ? Response.json({ error: { code: "forbidden", message: "Your role can't do this." } }, { status: 403 })
          : Response.json({ ...VIEW, differenceKobo: -500 }),
      ),
    );
    render(<TreasuryBoard />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
    expect(screen.getByText(/Paystack has ₦5.00 less/)).toBeTruthy();
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "x", message: "Down." } }, { status: 500 })),
    );
    render(<TreasuryBoard />);
    expect((await screen.findAllByText("Down.")).length).toBeGreaterThan(0);
  });
});
