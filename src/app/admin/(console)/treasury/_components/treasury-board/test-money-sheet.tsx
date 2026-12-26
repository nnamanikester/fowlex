"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { authRequest } from "@/lib/auth/client";

export function TestMoneySheet({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = React.useState<number | null>(5_000_000);
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Add test money"
      consequences={["The simulator only: money into Fowlex's Paystack, booked as funding.", "Never real money."]}
      confirmLabel="Add test money"
      reason={false}
      ready={!!amount}
      notReadyReason="Enter an amount."
      onConfirm={async () => {
        await authRequest("/api/treasury/test-money", "POST", { amountKobo: amount });
        await onDone();
      }}
    >
      <Field id="test-amount" label="Amount">
        {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
      </Field>
    </ConfirmSheet>
  );
}
