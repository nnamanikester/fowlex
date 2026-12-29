"use client";

import { CircleCheck, HandCoins, Send } from "lucide-react";

import { BankAccountField, type BankState } from "@/components/bank-account-field";
import { Segmented } from "@/components/ui/segmented";
import { type PayMethod } from "@/lib/expenses/rules";
import { type BankAccount, maskAccount } from "@/lib/suppliers/rules";
import type { SupplierView } from "@/lib/suppliers/service";

import { useOnline } from "@/lib/offline/online";
import { PAYSTACK_NEEDS_SIGNAL } from "../spend-words";
import { Choice } from "./choice";
import { type Paid } from "./helpers";

/** How it's paid: through Paystack, already, or later, and the bank account when it's needed. */
export function PaidFields({
  payable,
  choice,
  setPaid,
  supplier,
  bank,
  setBank,
  setBankState,
  askBank,
  saveSupplier,
  setSaveSupplier,
  payeeName,
  how,
  setHow,
  error,
}: {
  payable: boolean;
  choice: Paid;
  setPaid: (p: Paid) => void;
  supplier: SupplierView | undefined;
  bank: BankAccount | null;
  setBank: (b: BankAccount | null) => void;
  setBankState: (s: BankState) => void;
  askBank: boolean;
  saveSupplier: boolean;
  setSaveSupplier: (v: boolean) => void;
  payeeName: string;
  how: Extract<PayMethod, "cash" | "transfer" | "pos">;
  setHow: (v: Extract<PayMethod, "cash" | "transfer" | "pos">) => void;
  error: (field: string) => string | undefined;
}) {
  const signal = useOnline();
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-sm font-semibold text-fg">How is it paid?</legend>
      <div role="radiogroup" aria-label="How is it paid?" className="grid gap-2">
        {/* Offered only when it can work: never a payment the business can't make. */}
        {payable && (
          <Choice
            checked={choice === "paystack"}
            disabled={!signal}
            onSelect={() => setPaid("paystack")}
            icon={<Send />}
            title="Pay now with Paystack"
            detail={
              !signal
                ? PAYSTACK_NEEDS_SIGNAL.replace("Still owed", "Pay later")
                : supplier?.bank
                  ? `To ${supplier.bank.accountName}, ${supplier.bank.bankName} ${maskAccount(supplier.bank.accountNumber)}. You confirm next.`
                  : bank
                    ? `To ${bank.accountName}, ${bank.bankName} ${maskAccount(bank.accountNumber)}. You confirm next.`
                    : "To any bank account: enter it below."
            }
          />
        )}
        <Choice
          checked={choice === "already"}
          onSelect={() => setPaid("already")}
          icon={<CircleCheck />}
          title="Already paid"
          detail="Cash, your own bank transfer or POS"
        />
        <Choice
          checked={choice === "later"}
          onSelect={() => setPaid("later")}
          icon={<HandCoins />}
          title="Pay later"
          detail={supplier ? `Shows as owed to ${supplier.name}` : "Shows as owed"}
        />
      </div>
      {askBank && (
        <div className="space-y-3 rounded-xl border border-line p-4">
          <p className="text-sm font-semibold text-fg">
            {choice === "paystack" ? "Bank account to pay" : "Their bank account (optional, so an owner can pay it)"}
          </p>
          <BankAccountField value={null} onChange={setBank} onState={setBankState} error={error("payeeBank")} />
          {bank && (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
                checked={saveSupplier}
                onChange={(e) => setSaveSupplier(e.target.checked)}
              />
              <span>
                <span className="block font-semibold text-fg">Save as a supplier</span>
                <span className="text-fg-muted">
                  To pay {payeeName.trim() || bank.accountName} again without typing the account.
                </span>
              </span>
            </label>
          )}
        </div>
      )}
      {choice === "already" && (
        <Segmented
          label="Paid by"
          className="w-full"
          value={how}
          onChange={setHow}
          options={[
            { value: "cash", label: "Cash" },
            { value: "transfer", label: "Transfer" },
            { value: "pos", label: "POS" },
          ]}
        />
      )}
      {error("method") && <p className="text-[13px] font-medium text-danger-fg">{error("method")}</p>}
    </fieldset>
  );
}
