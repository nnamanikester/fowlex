// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PayView } from "./pay-view";
import type { PayPage } from "@/lib/collections/service";
import { chargesFor, defaultSchedule } from "@/lib/money/charges";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

const BILL: PayPage = {
  token: "t".repeat(24),
  farm: { name: "Green Acres", phone: "0803 000 0000", email: "" },
  brand: { primary: null, accent: null, theme: null },
  customerName: "The Grill",
  number: "INV-2026-0001",
  issueDate: "2026-11-28",
  dueDate: "2026-12-12",
  lines: [{ description: "10 birds", amountKobo: 7_000_000 }],
  totalKobo: 7_000_000,
  paidKobo: 0,
  balanceKobo: 7_000_000,
  state: "sent",
  account: null,
  lastPaid: null,
  online: true,
  bank: null,
  // The farm carrying Paystack's fee (the setting turned that way); the customer paying it, below.
  charges: chargesFor({
    kind: "payment",
    amount: 7_000_000,
    schedule: { ...defaultSchedule({ countryCode: "NG", currency: "NGN" }), feePaidBy: "business" },
  }),
};

describe("the pay page", () => {
  it("offers card and transfer when the farm takes payments online", () => {
    render(<PayView data={BILL} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(within(how).getByRole("button", { name: "Pay ₦70,000" })).toBeTruthy();
    expect(within(how).getByRole("button", { name: "Get an account number" })).toBeTruthy();
  });

  it("shows what the customer pays and the charges the farm carries on it, before paying", () => {
    render(<PayView data={BILL} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    const text = how.querySelector('dl[aria-label="Charges"]')?.textContent ?? "";
    expect(text).toContain("Amount₦70,000.00");
    expect(text).toContain("Paystack's fee, paid by Green Acres−₦1,150.00");
    expect(text).toContain("You pay₦70,000.00");
    expect(text).toContain("Green Acres receives₦68,850.00");
  });

  it("says plainly the customer pays Paystack's fee on top, and asks that total at checkout", () => {
    const charges = chargesFor({
      kind: "payment",
      amount: 7_000_000,
      schedule: defaultSchedule({ countryCode: "NG", currency: "NGN" }),
    });
    render(<PayView data={{ ...BILL, charges }} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(
      within(how).getByText("Paystack's fee is added on top of the bill: you pay it, not Green Acres."),
    ).toBeTruthy();
    const text = how.querySelector('dl[aria-label="Charges"]')?.textContent ?? "";
    expect(text).toContain("Amount₦70,000.00");
    expect(text).toContain("Paystack's fee, added on top+₦1,167.52");
    expect(text).toContain("You pay₦71,167.52");
    expect(within(how).getByRole("button", { name: "Pay ₦71,167.52" })).toBeTruthy();
  });

  it("says to pay the farm directly, calmly, when its plan doesn't take payments online", () => {
    render(<PayView data={{ ...BILL, online: false }} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(within(how).getByText("Pay Green Acres directly")).toBeTruthy();
    expect(within(how).getByText(/Pay the way you usually pay Green Acres/)).toBeTruthy();
    expect(within(how).queryByRole("button")).toBeNull();
    // The bill itself is all there.
    expect(screen.getByText("INV-2026-0001")).toBeTruthy();
  });

  it("shows the farm's own bank account instead of Pay now, with the invoice as the reference", () => {
    const bank = { bankName: "Guaranty Trust Bank", accountNumber: "0123456789", accountName: "Green Acres Ltd" };
    render(<PayView data={{ ...BILL, online: false, bank }} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(within(how).queryByRole("button", { name: /Pay ₦/ })).toBeNull();
    expect(within(how).getByText("Guaranty Trust Bank")).toBeTruthy();
    expect(within(how).getByText("0123456789")).toBeTruthy();
    expect(within(how).getByText("Green Acres Ltd")).toBeTruthy();
    expect(within(how).getByText(/Transfer ₦70,000 from your bank app/).textContent).toContain(
      "with INV-2026-0001 as the reference",
    );
    expect(within(how).getByRole("button", { name: "Copy the account number" })).toBeTruthy();
    // No charges to show: the farm gets it all.
    expect(how.querySelector('dl[aria-label="Charges"]')).toBeNull();
  });
});
