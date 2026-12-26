"use client";

import * as React from "react";

import { CodeField, PasswordField } from "../proof-fields";
import { BankAccountField } from "@/components/bank-account-field";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import type { BankAccount } from "@/lib/suppliers/rules";
import { useAction } from "@/lib/use-action";

import { type SheetProps } from "./withdraw-sheet";

/**
 * Adding or changing the bank account: checked with the bank, then the password and a code. The
 * first one can be added while the business only reads (so it can withdraw); a change can't.
 */
export function BankSheet({ first = false, onClose, onDone }: SheetProps & { first?: boolean }) {
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Bank account for withdrawals"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={!first}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!bank || !password || code.length !== 6}
            reason="Check the account, then enter your password and the code."
            onClick={() =>
              void action.run(
                () =>
                  apiRequest("/api/wallet/bank", "POST", {
                    bankCode: bank!.bankCode,
                    accountNumber: bank!.accountNumber,
                    password,
                    code,
                  }),
                { success: "Saved. Every owner was told.", onSuccess: onDone },
              )
            }
          >
            Save the account
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">
          For safety, nothing can be withdrawn for 48 hours after the account changes, and every owner gets an email.
        </p>
        <BankAccountField
          value={bank}
          onChange={setBank}
          error={action.fieldError("accountNumber") ?? action.fieldError("bankCode")}
        />
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="bank" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
