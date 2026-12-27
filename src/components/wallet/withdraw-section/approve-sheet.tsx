"use client";

import * as React from "react";

import { CodeField, PinField } from "../proof-fields";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import type { WithdrawalView } from "@/lib/wallets/withdrawals";

import { type SheetProps } from "./withdraw-sheet";

/** Another owner looks at a withdrawal waiting for them, and approves (PIN and code) or declines it. */
export function ApproveSheet({ withdrawal: w, onClose, onDone }: SheetProps & { withdrawal: WithdrawalView }) {
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  const money = (m: number) => formatMoney(m, w.currency);
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={`Approve ${money(w.amountKobo)}?`}
      subtitle={`${w.requestedBy.name} asked to withdraw it to ${w.bank.accountName} ${w.bank.accountNumber}.`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.isPending("approve")}
            disabled={pin.length !== 6 || code.length !== 6}
            reason="Enter your PIN and the code."
            onClick={() =>
              void action.run(
                () => apiRequest(`/api/wallet/withdrawals/${w.id}`, "POST", { decision: "approve", pin, code }),
                { key: "approve", success: "Approved.", onSuccess: onDone },
              )
            }
          >
            Approve
          </Button>
          <Button
            changes={false}
            size="lg"
            variant="secondary"
            fullWidth
            loading={action.isPending("decline")}
            onClick={() =>
              void action.run(() => apiRequest(`/api/wallet/withdrawals/${w.id}`, "POST", { decision: "decline" }), {
                key: "decline",
                success: "Declined: the money is back in the wallet.",
                onSuccess: onDone,
              })
            }
          >
            Decline
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">
          Approve only if you know about it. Declining puts the money back in the wallet.
        </p>
        <PinField value={pin} onChange={setPin} action={action} />
        <CodeField purpose="approve" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
