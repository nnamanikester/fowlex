// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentsSettings } from "./payments-settings";
import type { PaymentsOverview } from "@/lib/payments/online";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MANUAL: PaymentsOverview = {
  choice: "manual",
  onlineAllowed: true,
  bank: null,
  pinSet: false,
  farmBank: { bankName: "Guaranty Trust Bank", accountNumber: "0123456789", accountName: "Sunrise Poultry" },
};

describe("Settings → Payments", () => {
  it("shows the choice made in setup, and the bank account customers pay into", () => {
    render(<PaymentsSettings initial={MANUAL} />);
    expect(screen.getByRole("button", { name: /I record payments myself/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Guaranty Trust Bank 0123456789 (Sunrise Poultry)")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("switches to online payments, and points to the wallet to finish", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ...MANUAL, choice: "online" }), { status: 200 });
      }),
    );
    render(<PaymentsSettings initial={MANUAL} />);
    fireEvent.click(screen.getByRole("button", { name: /Online, through Fowlex/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Customers can pay online/)).toBeTruthy();
    expect(sent).toEqual([{ choice: "online" }]);
    expect(screen.getByText("No bank account yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Finish in the wallet" }).getAttribute("href")).toBe("/wallet");
  });

  it("says why online isn't offered on a plan without it, and shows a refusal in words", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { code: "x", message: "Try again." } }), { status: 400 })),
    );
    render(<PaymentsSettings initial={{ ...MANUAL, onlineAllowed: false, farmBank: null }} />);
    expect(screen.getByText(/Not in your plan/)).toBeTruthy();
    expect(screen.getByText("No bank account on your invoices yet")).toBeTruthy();
    render(
      <PaymentsSettings initial={{ ...MANUAL, choice: "online", bank: "GTBank ••••6789 (ADA OBI)", pinSet: true }} />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /I record payments myself/ })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[1]);
    await waitFor(() => expect(screen.getByText("Try again.")).toBeTruthy());
  });
});
