"use client";

import * as React from "react";
import Link from "next/link";
import { HandCoins, Smartphone } from "lucide-react";

import { Panel } from "@/components/kit/panel";
import { Choice } from "@/components/simple-flow";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { PaymentsOverview } from "@/lib/payments/online";

/**
 * Settings → Payments: how customers pay the business (chosen first in setup) and what each way has
 * set up: the wallet's bank account and PIN for online payments, the farm's own account on its
 * invoices for payments recorded by hand.
 */
export function PaymentsSettings({ initial }: { initial: PaymentsOverview }) {
  const [view, setView] = React.useState(initial);
  const [choice, setChoice] = React.useState(initial.choice);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      setView(await apiRequest<PaymentsOverview>("/api/settings/payments", "PATCH", { choice }));
      setSaved(true);
    } catch (e) {
      setProblem((e as AuthError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Panel
        title="How customers pay you"
        description="Change it any time. Invoices already sent keep how they said to pay."
      >
        <div className="space-y-3" role="radiogroup" aria-label="How customers pay">
          <Choice
            mark="radio"
            selected={choice === "online"}
            onSelect={() => {
              setSaved(false);
              setChoice("online");
            }}
            icon={<Smartphone strokeWidth={1.75} />}
            title="Online, through Fowlex"
            detail="Customers pay by card or transfer from their invoice; the money lands in your wallet."
            disabledReason={
              view.onlineAllowed ? undefined : "Not in your plan. See the plans with online payments in Billing."
            }
          />
          <Choice
            mark="radio"
            selected={choice === "manual"}
            onSelect={() => {
              setSaved(false);
              setChoice("manual");
            }}
            icon={<HandCoins strokeWidth={1.75} />}
            title="I record payments myself"
            detail="Cash, transfer to your own account, or POS. Customers see your bank account on invoices."
          />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button onClick={save} loading={busy} disabled={choice === view.choice}>
            Save
          </Button>
          {saved && choice === view.choice && (
            <p role="status" className="text-sm text-success-fg">
              Saved. {view.choice === "online" ? "Customers can pay online." : "You record payments yourself."}
            </p>
          )}
          {problem && (
            <p role="alert" className="text-sm text-danger-fg">
              {problem}
            </p>
          )}
        </div>
      </Panel>

      {view.choice === "online" ? (
        <Panel title="Your wallet" description="Where withdrawals go, and the PIN that guards them.">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-fg-muted">Withdrawals go to</dt>
              <dd className="font-semibold text-fg">{view.bank ?? "No bank account yet"}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">Withdrawal PIN</dt>
              <dd className="font-semibold text-fg">{view.pinSet ? "Set" : "Not set yet"}</dd>
            </div>
          </dl>
          <Link href="/wallet" className="focus-ring mt-4 inline-flex rounded-md text-sm font-semibold text-brand-fg">
            {view.bank && view.pinSet ? "Open the wallet" : "Finish in the wallet"}
          </Link>
        </Panel>
      ) : (
        <Panel
          title="Your bank account on invoices"
          description="Where customers send money when they pay you directly."
        >
          <p className="text-sm font-semibold text-fg">
            {view.farmBank
              ? `${view.farmBank.bankName} ${view.farmBank.accountNumber} (${view.farmBank.accountName})`
              : "No bank account on your invoices yet"}
          </p>
          <Link href="/settings" className="focus-ring mt-4 inline-flex rounded-md text-sm font-semibold text-brand-fg">
            {view.farmBank ? "Change it in General" : "Add it in General"}
          </Link>
        </Panel>
      )}
    </div>
  );
}
