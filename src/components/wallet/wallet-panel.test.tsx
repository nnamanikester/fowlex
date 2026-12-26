// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TopUp, WalletPanel } from "./wallet-panel";
import { CanChangeProvider } from "@/lib/read-only";
import type { TopUpView } from "@/lib/wallets/deposits";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const WALLET = { currency: "NGN", mode: "test" as const, balance: 4_915_000, held: 1_000_000, available: 3_915_000 };
const CHARGES = {
  kind: "payment" as const,
  feePaidBy: "business" as const,
  currency: "NGN",
  amount: 2_000_000,
  paystackFee: 40_000,
  fowlexCharge: 0,
  net: 1_960_000,
  total: 2_000_000,
  lines: [],
};
const TOP: TopUpView = {
  id: "t1",
  reference: "fwx-top-1",
  amountKobo: 2_000_000,
  method: "transfer",
  status: "waiting",
  url: "",
  accountNumber: "9900000001",
  accountName: "PAYSTACK-TITAN FOWLEX",
  bankName: "Paystack-Titan",
  expiresAt: "2026-12-15T10:00:00.000Z",
  charges: CHARGES,
};

function server(answers: ((path: string) => unknown)[]) {
  const sent: { path: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/help/screens") return new Response(JSON.stringify({ screens: {} }));
      sent.push({ path, method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) });
      const answer = (answers.shift() ?? (() => TOP))(path);
      return new Response(JSON.stringify(answer), { status: 200 });
    }),
  );
  return sent;
}

describe("the wallet on Finance, and topping it up", () => {
  it("on Finance, shows what's in it and what can be spent, and links to the wallet page", () => {
    render(<WalletPanel wallet={WALLET} />);
    const panel = screen.getByRole("region", { name: "Wallet" });
    expect(within(panel).getByText("₦49,150.00")).toBeTruthy();
    expect(within(panel).getByText("₦39,150.00")).toBeTruthy();
    expect(within(panel).getByText("₦10,000.00 is on its way out to someone.")).toBeTruthy();
    expect(
      within(panel)
        .getByRole("link", { name: /Open the wallet/ })
        .getAttribute("href"),
    ).toBe("/wallet");
    expect(screen.queryByRole("button", { name: "Top up" })).toBeNull();
  });

  it("tops up by transfer, paying Paystack's fee on top: the account, the total to send, the whole amount in", async () => {
    const onTop = {
      ...CHARGES,
      feePaidBy: "customer" as const,
      paystackFee: 40_610,
      total: 2_040_610,
      net: 2_000_000,
    };
    server([() => ({ ...TOP, charges: onTop })]);
    render(<TopUp currency="NGN" />);
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    // How much first: nothing typed, it says so.
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(await within(sheet).findByText("Enter how much.")).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText("Amount"), { target: { value: "20000" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(within(sheet).getByRole("button", { name: /Bank transfer/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet).getByRole("button", { name: /Bank transfer/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe("Put ₦20,000.00 into the wallet by bank transfer.");
    expect(
      within(sheet).getByText(/You pay Paystack's fee on top, and the whole ₦20,000.00 goes into the wallet/),
    ).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Get the account" }));
    await waitFor(() => expect(within(sheet).getByText("9900000001")).toBeTruthy());
    expect(within(sheet).getByText(/Transfer exactly ₦20,406.10 from your bank app/)).toBeTruthy();
    expect(
      within(sheet).getByText("You pay Paystack's fee on top, so the whole top-up goes into the wallet."),
    ).toBeTruthy();
    const charges = within(sheet).getByLabelText("Charges");
    expect(within(charges).getByText("+₦406.10")).toBeTruthy();
    expect(within(charges).getByText("Into the wallet")).toBeTruthy();
  });

  it("tops up by transfer: the account to send to, the fee off it, and watches until it lands", async () => {
    const sent = server([() => TOP, () => ({ ...TOP, status: "paid" })]);
    // The business carrying Paystack's fee (the setting turned that way).
    render(<TopUp currency="NGN" feePaidBy="business" />);
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    const sheet = screen.getByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Amount"), { target: { value: "20000" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Bank transfer/ }));
    expect(within(sheet).getByText(/Paystack's fee comes off what you put in/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Get the account" }));
    await waitFor(() => expect(within(sheet).getByText("9900000001")).toBeTruthy());
    expect(sent[0]).toMatchObject({
      path: "/api/wallet/top-up",
      method: "POST",
      body: { amountKobo: 2_000_000, method: "transfer" },
    });
    // What Paystack keeps, and what reaches the wallet, before anything is sent.
    const charges = within(sheet).getByLabelText("Charges");
    expect(within(charges).getByText("−₦400.00")).toBeTruthy();
    expect(within(charges).getByText("₦19,600.00")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "I've sent it" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[1]).toMatchObject({ path: "/api/wallet/top-up/t1", method: "GET" });
  });

  it("tops up by card: off to Paystack's checkout", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const sent = server([() => ({ ...TOP, method: "card", url: "https://checkout.paystack.com/x" })]);
    render(<TopUp currency="NGN" />);
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    const sheet = screen.getByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Amount"), { target: { value: "5000" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Card/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Pay by card" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/x"));
    expect(sent[0].body).toEqual({ amountKobo: 500_000, method: "card" });
    // The next top-up on this phone starts from the card.
    cleanup();
    render(<TopUp currency="NGN" />);
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByRole("button", { name: /^Card/ }).textContent).toContain("Usually this");
    window.localStorage.clear();
  });

  it("takes a refused amount back to its question", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: "invalid", field: "amountKobo", message: "Top up at least ₦100." } }),
            { status: 400 },
          ),
      ),
    );
    render(<TopUp currency="NGN" />);
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /Bank transfer/ }));
    fireEvent.click(screen.getByRole("button", { name: "Get the account" }));
    expect(await screen.findByText("Top up at least ₦100.")).toBeTruthy();
    expect(screen.getByLabelText("Amount")).toBeTruthy();
  });

  it("back from the card checkout, says whether it's in", async () => {
    server([() => ({ ...TOP, status: "paid" })]);
    render(<TopUp currency="NGN" returned="t1" />);
    expect(await screen.findByText("Your top-up is in the wallet.")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
    cleanup();
    server([() => TOP]);
    render(<TopUp currency="NGN" returned="t1" />);
    expect(await screen.findByText(/hasn't confirmed your top-up yet/)).toBeTruthy();
  });

  it("waits while the business only reads: Top up says why and shows the plans", () => {
    const blocked = vi.fn();
    render(
      <CanChangeProvider value={{ canChange: false, blocked }}>
        <TopUp currency="NGN" />
      </CanChangeProvider>,
    );
    const top = screen.getByRole("button", { name: "Top up" });
    expect(top.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(top);
    expect(blocked).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
