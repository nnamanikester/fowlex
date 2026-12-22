// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BankAccountField } from "./bank-account-field";
import type { BankAccount } from "@/lib/suppliers/rules";

const FOUND: BankAccount = { bankCode: "058", bankName: "GTBank", accountNumber: "0123456789", accountName: "ADA OBI" };

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path.startsWith("/api/banks/resolve") ? Response.json(FOUND) : Response.json([{ code: "058", name: "GTBank" }]),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A form like setup's: an error it sets on submit, cleared when the account changes. */
function Form({ onChange }: { onChange: (a: BankAccount | null) => void }) {
  const [error, setError] = React.useState<string>();
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!bank) setError("Choose your bank and enter the 10-digit account number.");
      }}
    >
      <BankAccountField
        value={bank}
        error={error}
        onChange={(a) => {
          onChange(a);
          setError(undefined);
          setBank(a);
        }}
      />
      <button type="submit">Use this account</button>
    </form>
  );
}

describe("a bank account field", () => {
  it("says nothing to the form when it appears, so an error the form sets right away stays", async () => {
    const onChange = vi.fn();
    render(<Form onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Use this account" }));
    expect(await screen.findByText("Choose the bank")).toBeTruthy();
    expect(screen.getByText(/Choose your bank and enter the 10-digit account number/)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("tells the form as it's filled in, and the account once the bank names it", async () => {
    const onChange = vi.fn();
    render(<Form onChange={onChange} />);
    await screen.findByText("Choose the bank");
    fireEvent.click(screen.getByRole("combobox", { name: "Bank" }));
    fireEvent.click(await screen.findByRole("option", { name: "GTBank" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    fireEvent.change(screen.getByLabelText("Account number"), { target: { value: "0123456789" } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(onChange).toHaveBeenLastCalledWith(FOUND);
    expect(await screen.findByText("ADA OBI")).toBeTruthy();
  });
});
