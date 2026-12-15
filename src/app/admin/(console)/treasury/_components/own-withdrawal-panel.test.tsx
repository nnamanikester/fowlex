// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OwnWithdrawalPanel } from "./own-withdrawal-panel";
import type { OwnWithdrawalView } from "@/lib/wallets/own-withdrawal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const VIEW: OwnWithdrawalView = {
  currency: "NGN",
  oursKobo: 12_500_000,
  setAsideKobo: 0,
  largestKobo: 12_495_000,
  bank: { bankName: "GTBank", accountNumber: "••••6785", accountName: "FOWLEX LTD", setByName: "Tola" },
  bankReadyAt: null,
  pinSet: true,
  can: true,
  withdrawals: [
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
};

function server(answers: Record<string, unknown> = {}) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init?.body ?? "{}")) });
      const a = answers[path];
      if (a) return Response.json({ error: a }, { status: 409 });
      return Response.json(VIEW);
    }),
  );
  return sent;
}

describe("Fowlex's own withdrawal on Treasury", () => {
  it("shows what's Fowlex's own and withdraws with the PIN, an authenticator code and a reason", async () => {
    const sent = server();
    render(<OwnWithdrawalPanel />);
    const panel = await screen.findByRole("region", { name: "Fowlex's own withdrawal" });
    expect(panel.textContent).toContain("₦124,950.00");
    expect(panel.textContent).toContain("FOWLEX LTD");
    expect(within(panel).getByRole("list", { name: "Fowlex's withdrawals" }).textContent).toContain(
      "November earnings",
    );
    const form = within(panel).getByRole("form", { name: "Withdraw Fowlex's money" });
    fireEvent.change(within(form).getByLabelText("Amount"), { target: { value: "100000" } });
    fireEvent.change(within(form).getByLabelText("Why"), { target: { value: "December earnings" } });
    fireEvent.change(within(form).getByLabelText("Your withdrawal PIN"), { target: { value: "482915" } });
    fireEvent.change(within(form).getByLabelText("Authenticator code"), { target: { value: "123 456" } });
    fireEvent.click(within(form).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(sent.find((s) => s.path === "/api/treasury/own" && s.body.amountKobo)).toBeTruthy());
    const body = sent.find((s) => s.path === "/api/treasury/own" && s.body.amountKobo)!.body;
    expect(body).toMatchObject({ amountKobo: 10_000_000, pin: "482915", code: "123456", reason: "December earnings" });
    expect(String(body.key)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it("sets the company bank account and the PIN, and says what's wrong", async () => {
    const sent = server({
      "/api/treasury/own/bank": { code: "wrong_code", message: "That authenticator code isn't right.", field: "code" },
    });
    render(<OwnWithdrawalPanel />);
    const bank = await screen.findByRole("form", { name: "Company bank account" });
    fireEvent.change(within(bank).getByLabelText("Bank code"), { target: { value: "058" } });
    fireEvent.change(within(bank).getByLabelText("Account number"), { target: { value: "0123456785" } });
    fireEvent.change(within(bank).getByLabelText("Why"), { target: { value: "Fowlex's new account" } });
    fireEvent.change(within(bank).getByLabelText("Authenticator code"), { target: { value: "111222" } });
    fireEvent.click(within(bank).getByRole("button", { name: "Save the account" }));
    expect(await within(bank).findByText("That authenticator code isn't right.")).toBeTruthy();
    const pin = screen.getByRole("form", { name: "Withdrawal PIN" });
    fireEvent.change(within(pin).getByLabelText("New PIN"), { target: { value: "482915" } });
    fireEvent.change(within(pin).getByLabelText("Your password"), { target: { value: "a-long-staff-password" } });
    fireEvent.change(within(pin).getByLabelText("Authenticator code"), { target: { value: "333444" } });
    fireEvent.click(within(pin).getByRole("button", { name: "Save the PIN" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/own/pin")?.body).toEqual({
        pin: "482915",
        password: "a-long-staff-password",
        code: "333444",
      }),
    );
  });

  it("without treasury.withdraw, only looks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...VIEW, can: false, bank: null, withdrawals: [] })),
    );
    render(<OwnWithdrawalPanel />);
    expect(await screen.findByText("No company bank account yet.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Withdraw Fowlex's money" })).toBeNull();
  });
});
