"use client";

import * as React from "react";

import { CodeField, PinField } from "../proof-fields";
import { Field } from "@/components/auth";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { useAction } from "@/lib/use-action";
import type { WithdrawalView, WithdrawPanel } from "@/lib/wallets/withdrawals";

import { STATUS, newKey } from "./helpers";

export type SheetProps = { onClose: () => void; onDone: () => void | Promise<void> };

/** How much, the charges on it, then the PIN and a code: one key for the request, so a second tap sends nothing more. */
export function WithdrawSheet({ panel, onClose, onDone }: SheetProps & { panel: WithdrawPanel }) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [charges, setCharges] = React.useState<{ charges: Charges; enough: boolean } | null>(null);
  const [pin, setPin] = React.useState("");
  const [code, setCode] = React.useState("");
  const [result, setResult] = React.useState<WithdrawalView | null>(null);
  const key = React.useRef(newKey());
  const action = useAction();
  const money = (m: number) => formatMoney(m, panel.currency);

  React.useEffect(() => {
    if (!amount) return;
    let live = true;
    const timer = setTimeout(() => {
      apiRequest<{ charges: Charges; enough: boolean }>(
        `/api/wallet/withdrawals/preview?amountKobo=${amount}`,
        "GET",
      ).then(
        (p) => live && setCharges(p),
        () => live && setCharges(null),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [amount]);

  const submit = () =>
    void action.run(
      () =>
        apiRequest<WithdrawalView>("/api/wallet/withdrawals", "POST", {
          amountKobo: amount,
          pin,
          code,
          key: key.current,
        }),
      { onSuccess: (w) => setResult(w) },
    );

  if (result)
    return (
      <Sheet
        open
        onClose={() => void onDone()}
        title="Withdrawal asked for"
        footer={
          <Button changes={false} size="lg" fullWidth onClick={() => void onDone()}>
            Done
          </Button>
        }
      >
        <div className="space-y-3 text-sm text-fg">
          <p>
            <span className="num font-semibold">{money(result.amountKobo)}</span> to {result.bank.accountName}{" "}
            {result.bank.accountNumber}: <Badge tone={STATUS[result.status].tone}>{STATUS[result.status].label}</Badge>
          </p>
          <p className="text-fg-muted">
            {result.status === "approval"
              ? "Another owner approves it within 24 hours. The money is set aside until then."
              : result.status === "review"
                ? "Fowlex checks it first, usually within a working day. The money is set aside until then."
                : result.status === "failed"
                  ? `It didn't go: ${result.failure} The money is back in the wallet.`
                  : "Every owner gets an email about it."}
          </p>
        </div>
      </Sheet>
    );

  const tooSmall = amount !== null && amount < panel.rules.minMinor;
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Withdraw"
      help={<HelpLink screen="sheet:withdraw" />}
      subtitle={
        panel.bank ? `To ${panel.bank.accountName}, ${panel.bank.bankName} ${panel.bank.accountNumber}` : undefined
      }
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!amount || tooSmall || pin.length !== 6 || code.length !== 6 || charges?.enough === false}
            reason={
              !amount
                ? "Enter how much."
                : tooSmall
                  ? `At least ${money(panel.rules.minMinor)}.`
                  : charges?.enough === false
                    ? "There isn't enough in the wallet."
                    : "Enter your PIN and the code from your email."
            }
            onClick={submit}
          >
            Withdraw {amount ? money(amount) : ""}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Field
          id="withdraw-amount"
          label="Amount"
          error={action.fieldError("amountKobo")}
          hint={`${money(panel.availableKobo)} can be withdrawn now. From ${money(panel.rules.minMinor)} to ${money(panel.rules.maxPerWithdrawalMinor)} at once.`}
        >
          {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} placeholder="50,000.00" />}
        </Field>
        {amount && charges && <ChargeSummary charges={charges.charges} />}
        <PinField value={pin} onChange={setPin} action={action} />
        <CodeField purpose="withdraw" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
