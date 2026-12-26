"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { Input } from "@/components/ui/input";
import { authRequest } from "@/lib/auth/client";
import type { TreasuryView } from "@/lib/wallets/treasury";

export function FundingSheet({
  open,
  view,
  onClose,
  onDone,
}: {
  open: boolean;
  view: TreasuryView;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [v, setV] = React.useState(view.funding ?? { bankName: "", accountNumber: "", accountName: "" });
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title={view.funding ? "Change the funding account" : "Set the funding account"}
      consequences={[
        "The top-up account the Paystack Dashboard shows (Balance, then Top up).",
        "Money sent to it is booked on the platform wallet as funding.",
      ]}
      confirmLabel="Save the account"
      ready={!!v.bankName.trim() && !!v.accountNumber.trim() && !!v.accountName.trim()}
      notReadyReason="Enter the bank, the account number and the account name."
      onConfirm={async (reason) => {
        await authRequest("/api/treasury/funding", "PATCH", { ...v, reason });
        await onDone();
      }}
    >
      <Field id="funding-bank" label="Bank">
        {(a11y) => <Input {...a11y} value={v.bankName} onChange={(e) => setV({ ...v, bankName: e.target.value })} />}
      </Field>
      <Field id="funding-number" label="Account number">
        {(a11y) => (
          <Input
            {...a11y}
            inputMode="numeric"
            value={v.accountNumber}
            onChange={(e) => setV({ ...v, accountNumber: e.target.value })}
          />
        )}
      </Field>
      <Field id="funding-name" label="Account name">
        {(a11y) => (
          <Input {...a11y} value={v.accountName} onChange={(e) => setV({ ...v, accountName: e.target.value })} />
        )}
      </Field>
    </ConfirmSheet>
  );
}
