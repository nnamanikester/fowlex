// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsForm } from "./settings-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const INITIAL = {
  // None set yet: the business's own name, filled in by readSettings.
  businessName: "Green Acres",
  appName: "",
  address: "",
  phone: "",
  email: "",
  invoicePrefix: "INV",
  nextInvoiceNumber: 1,
  paymentTermsDays: 14,
  vatEnabled: false,
  remindOverdue: true,
  vatRateBps: 750,
  bankName: "",
  accountNumber: "",
  accountName: "",
  expenseApprovalLimitKobo: 10_000_000,
  defaultPricePerKgKobo: null,
  stockingDensity: 10,
  houseRestDays: 14,
  overheadMethod: "bird-days",
};

afterEach(cleanup);

describe("the settings form", () => {
  it("starts from the business's own name, and suggests it for the app and the bank account", () => {
    render(<SettingsForm initial={INITIAL} />);
    const name = screen.getByLabelText(/Business name/) as HTMLInputElement;
    expect(name.value).toBe("Green Acres");
    expect(screen.getByLabelText("Account name").getAttribute("placeholder")).toBe("Green Acres");
    fireEvent.change(name, { target: { value: "Green Acres Ltd" } });
    expect(screen.getByLabelText("Account name").getAttribute("placeholder")).toBe("Green Acres Ltd");
    expect(document.body.textContent).not.toContain("Fowlex Farms");
  });
});
