"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, LoaderCircle, Plus } from "lucide-react";

import { Field } from "@/components/auth";
import { CopyButton, Panel } from "@/components/kit";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import type { TopUpView } from "@/lib/wallets/deposits";
import type { WalletSummary } from "@/lib/wallets/service";

/** How often, and for how long, the sheet looks for a transfer after "I've sent it". */
export const WATCH_EVERY_MS = 10_000;
const WATCH_FOR_MS = 10 * 60_000;

/**
 * The business's wallet in brief: what's in it, what can be spent, and Top up. Money customers pay
 * online lands here; the full wallet page comes later. `returned` is a card top-up Paystack just
 * sent the owner back from (`?topup=`), checked once on arrival.
 */
export function WalletPanel({
  wallet,
  canTopUp,
  returned = null,
}: {
  wallet: WalletSummary;
  canTopUp: boolean;
  returned?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [back, setBack] = React.useState<TopUpView["status"] | null>(null);
  const money = (minor: number) => formatMoney(minor, wallet.currency);

  React.useEffect(() => {
    if (!returned) return;
    let live = true;
    apiRequest<TopUpView>(`/api/wallet/top-up/${encodeURIComponent(returned)}`, "GET").then(
      (t) => {
        if (!live) return;
        setBack(t.status);
        if (t.status === "paid") router.refresh();
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [returned, router]);

  return (
    <Panel
      label="Wallet"
      title="Wallet"
      description="What customers pay online lands here, less the charges on it."
      actions={
        canTopUp && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <Plus /> Top up
          </Button>
        )
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-fg-muted">In the wallet</p>
          <p className="num text-2xl font-bold text-fg-heading">{money(wallet.balance)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-fg-muted">Can be spent now</p>
          <p className="num text-2xl font-bold text-fg-heading">{money(wallet.available)}</p>
          {wallet.held > 0 && (
            <p className="text-xs text-fg-muted">{money(wallet.held)} is on its way out to someone.</p>
          )}
        </div>
      </div>
      {back && (
        <p role="status" className="border-t border-line px-5 py-3 text-sm text-fg-muted">
          {back === "paid"
            ? "Your top-up is in the wallet."
            : "Paystack hasn't confirmed your top-up yet. It's added as soon as it does."}
        </p>
      )}
      {open && (
        <TopUpSheet
          currency={wallet.currency}
          onClose={() => setOpen(false)}
          onPaid={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </Panel>
  );
}

/**
 * Topping up: how much, and by card (off to Paystack's checkout) or by transfer (a one-off account
 * to copy into a bank app, then watched until the money lands). Paystack's fee comes off it.
 */
export function TopUpSheet({
  currency,
  onClose,
  onPaid,
}: {
  currency: string;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [method, setMethod] = React.useState<"card" | "transfer">("transfer");
  const [top, setTop] = React.useState<TopUpView | null>(null);
  const [watching, setWatching] = React.useState<number | null>(null);
  const [gaveUp, setGaveUp] = React.useState(false);
  const action = useAction();
  const paid = React.useRef(onPaid);
  React.useEffect(() => {
    paid.current = onPaid;
  });

  // After "I've sent it": ask every 10 s, stop when it lands, after 10 minutes, or on close.
  React.useEffect(() => {
    if (watching === null || !top) return;
    let live = true;
    const tick = async () => {
      const t = await apiRequest<TopUpView>(`/api/wallet/top-up/${top.id}`, "GET").catch(() => null);
      if (!live) return;
      if (t?.status === "paid") {
        setWatching(null);
        paid.current();
      } else if (Date.now() - watching > WATCH_FOR_MS) {
        setWatching(null);
        setGaveUp(true);
      }
    };
    const timer = setInterval(() => void tick(), WATCH_EVERY_MS);
    void tick();
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [watching, top]);

  const start = () =>
    void action.run(() => apiRequest<TopUpView>("/api/wallet/top-up", "POST", { amountKobo: amount, method }), {
      onSuccess: (t) => {
        if (t.method === "card" && t.url) window.location.assign(t.url);
        else setTop(t);
      },
    });

  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Top up the wallet"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          {top ? (
            <Button
              size="lg"
              fullWidth
              loading={watching !== null}
              onClick={() => {
                setGaveUp(false);
                setWatching(Date.now());
              }}
            >
              I&apos;ve sent it
            </Button>
          ) : (
            <Button
              size="lg"
              fullWidth
              loading={action.busy}
              disabled={!amount}
              reason="Enter how much."
              onClick={start}
            >
              {method === "card" ? "Pay by card" : "Get the account"}
            </Button>
          )}
        </div>
      }
    >
      {top ? (
        <section className="space-y-4">
          <p className="text-sm text-fg-muted">
            Transfer exactly {formatMoney(top.amountKobo, currency)} from your bank app to this account. It works for an
            hour, for this top-up only.
          </p>
          <div className="space-y-3 rounded-xl border border-line bg-surface-subtle p-4">
            <div>
              <p className="text-xs font-semibold text-fg-muted">Bank</p>
              <p className="font-semibold text-fg">{top.bankName}</p>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-fg-muted">Account number</p>
                <p className="num text-2xl font-bold tracking-wider text-fg-heading">{top.accountNumber}</p>
              </div>
              <CopyButton value={top.accountNumber} label="Copy the account number" />
            </div>
            <div>
              <p className="text-xs font-semibold text-fg-muted">Account name</p>
              <p className="text-fg">{top.accountName}</p>
            </div>
          </div>
          <ChargeSummary charges={top.charges} />
          {watching !== null && (
            <p role="status" className="flex items-center gap-2 text-sm text-fg-muted">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> Watching for your money. You can close this:
              it&apos;s added either way.
            </p>
          )}
          {gaveUp && (
            <p role="status" className="text-sm text-warning-fg">
              Nothing yet. Bank transfers can take longer: it&apos;s added as soon as Paystack confirms it.
            </p>
          )}
        </section>
      ) : (
        <div className="space-y-5">
          <Field id="topUpAmount" label="Amount" error={action.fieldError("amountKobo")}>
            {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} placeholder="50,000.00" />}
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-fg">How</p>
            <Segmented
              label="How to top up"
              value={method}
              onChange={setMethod}
              options={[
                { value: "transfer", label: "Bank transfer" },
                { value: "card", label: "Card" },
              ]}
            />
          </div>
          <p className="flex items-start gap-2 text-sm text-fg-muted">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> Paystack&apos;s fee comes off what you put
            in; Fowlex charges nothing for a top-up.
          </p>
        </div>
      )}
    </Sheet>
  );
}
