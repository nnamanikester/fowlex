// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BusinessSettings } from "./business-settings";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-25" }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const INITIAL = {
  // None set yet: the business's own name, filled in by readSettings.
  businessName: "Green Acres",
  appName: "",
  address: "",
  phone: "",
  email: "",
  invoicePrefix: "INV",
  nextInvoiceNumber: 7,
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

function server() {
  const sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      sent.push({ url, method: init?.method ?? "GET", body });
      return new Response(JSON.stringify(body));
    }),
  );
  return sent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

const row = (name: RegExp) => screen.getByRole("button", { name });
const sheet = () => screen.getByRole("dialog");

describe("the business's settings", () => {
  it("reads as answers in small groups, starting from the business's own name", () => {
    render(<BusinessSettings initial={INITIAL} />);
    expect(row(/^Business name\s*Green Acres/)).toBeTruthy();
    expect(row(/^App name\s*The business name, Green Acres/)).toBeTruthy();
    expect(row(/^Next invoice number\s*INV.2026.0007/)).toBeTruthy();
    expect(row(/^Days customers have to pay\s*14 days/)).toBeTruthy();
    expect(row(/^VAT\s*Not charged/)).toBeTruthy();
    expect(row(/^Bank account customers pay into\s*Not set/)).toBeTruthy();
    expect(row(/^Expenses need an owner's approval above\s*₦100,000/)).toBeTruthy();
    expect(row(/^Price per kg to start a sale with\s*Set each time/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Fowlex Farms");
    // No long form to scroll and save.
    expect(screen.queryByRole("button", { name: /Save changes/ })).toBeNull();
  });

  it("changes one answer with one question, sending the rest as they were", async () => {
    const sent = server();
    render(<BusinessSettings initial={INITIAL} />);
    fireEvent.click(row(/^Days customers have to pay/));
    expect(within(sheet()).getByRole("heading", { name: "Change the days to pay" })).toBeTruthy();
    fireEvent.click(within(sheet()).getByRole("button", { name: "30" }));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      url: "/api/settings",
      method: "PATCH",
      body: { ...INITIAL, paymentTermsDays: 30, requestId: expect.any(String) },
    });
    await waitFor(() => expect(row(/^Days customers have to pay\s*30 days/)).toBeTruthy());
    expect(refresh).toHaveBeenCalled();
  });

  it("says what's wrong on the question, and sends nothing", async () => {
    const sent = server();
    render(<BusinessSettings initial={INITIAL} />);
    fireEvent.click(row(/^Business name/));
    fireEvent.change(within(sheet()).getByLabelText("Business name"), { target: { value: " " } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    expect(await within(sheet()).findByText("This can't be empty.")).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it("turns VAT on at a rate", async () => {
    const sent = server();
    render(<BusinessSettings initial={INITIAL} />);
    fireEvent.click(row(/^VAT/));
    fireEvent.click(within(sheet()).getByRole("button", { name: /Yes, charge VAT/ }));
    fireEvent.change(within(sheet()).getByLabelText(/At what rate/), { target: { value: "7.5" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ vatEnabled: true, vatRateBps: 750 }));
  });

  it("saves payment reminders with a tap", async () => {
    const sent = server();
    render(<BusinessSettings initial={INITIAL} />);
    fireEvent.click(row(/^Payment reminders/));
    fireEvent.click(within(sheet()).getByRole("button", { name: /No reminders/ }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ remindOverdue: false }));
  });

  it("adds the bank account as three questions, the business's name on it usually", async () => {
    const sent = server();
    render(<BusinessSettings initial={INITIAL} />);
    fireEvent.click(row(/^Bank account customers pay into/));
    expect(within(sheet()).getByText("Step 1 of 3")).toBeTruthy();
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(await within(sheet()).findByText("Type the bank's name, like GTBank.")).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Bank"), { target: { value: "GTBank" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    fireEvent.change(within(sheet()).getByLabelText("Account number"), { target: { value: "0123 4567" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(await within(sheet()).findByText("Use the 10-digit account number.")).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Account number"), { target: { value: "0123456789" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(sheet().querySelector("[data-confirm]")!.textContent).toBe(
      "Customers paying you directly pay into Green Acres, 0123456789 at GTBank.",
    );
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent[0]?.body).toMatchObject({ bankName: "GTBank", accountNumber: "0123456789", accountName: "" }),
    );
  });

  it("takes a bank account off", async () => {
    const sent = server();
    render(
      <BusinessSettings initial={{ ...INITIAL, bankName: "GTBank", accountNumber: "0123456789", accountName: "" }} />,
    );
    fireEvent.click(row(/^Bank account customers pay into\s*GTBank · 0123456789 · Green Acres/));
    fireEvent.change(within(sheet()).getByLabelText("Bank"), { target: { value: "" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Take the account off" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ bankName: "", accountNumber: "", accountName: "" }));
  });
});
