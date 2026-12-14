// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PayView } from "./pay-view";
import type { PayPage } from "@/lib/collections/service";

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
};

describe("the pay page", () => {
  it("offers card and transfer when the farm takes payments online", () => {
    render(<PayView data={BILL} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(within(how).getByRole("button", { name: "Pay ₦70,000" })).toBeTruthy();
    expect(within(how).getByRole("button", { name: "Get an account number" })).toBeTruthy();
  });

  it("says to pay the farm directly, calmly, when its plan doesn't take payments online", () => {
    render(<PayView data={{ ...BILL, online: false }} returned={null} simulated={false} />);
    const how = screen.getByRole("region", { name: "How to pay" });
    expect(within(how).getByText("Pay Green Acres directly")).toBeTruthy();
    expect(within(how).queryByRole("button")).toBeNull();
    // The bill itself is all there.
    expect(screen.getByText("INV-2026-0001")).toBeTruthy();
  });
});
