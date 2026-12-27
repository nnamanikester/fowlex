"use client";

import * as React from "react";
import { LoaderCircle, Send } from "lucide-react";
import { toast } from "sonner";

import { FormAlert } from "@/components/auth";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";
import type { PayoutView } from "@/lib/payouts/service";

import { type Preview } from "./helpers";

/** Who gets the money, the balance, and one confirmed tap to send it. */
export function PayStep({
  expense,
  onCancel,
  onDone,
}: {
  expense: ExpenseView;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [problem, setProblem] = React.useState<AuthError | null>(null);
  const [sending, setSending] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    apiRequest<Preview>(`/api/expenses/${expense.id}/pay`, "GET").then(
      (p) => live && setPreview(p),
      (e: AuthError) => live && setProblem(e),
    );
    return () => {
      live = false;
    };
  }, [expense.id]);

  const send = async () => {
    setSending(true);
    setProblem(null);
    try {
      const payout = await apiRequest<PayoutView>(`/api/expenses/${expense.id}/pay`, "POST");
      if (payout.status === "success")
        toast.success(`${formatNaira(payout.amountKobo)} sent to ${payout.recipient.accountName}.`);
      else if (payout.status === "otp") toast.message("Paystack sent an OTP. Enter it to release the transfer.");
      else if (payout.status === "failed") toast.error(payout.failure);
      else toast.message("The transfer is on its way. It updates when the bank confirms.");
      onDone();
    } catch (e) {
      setProblem(e as AuthError);
    } finally {
      setSending(false);
    }
  };

  if (problem && !preview)
    return (
      <div className="space-y-3">
        <FormAlert title={problem.message} />
        <Button variant="secondary" fullWidth onClick={onCancel}>
          Back
        </Button>
      </div>
    );
  if (!preview)
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <LoaderCircle className="size-4 animate-spin" aria-hidden /> Checking the account and your wallet…
      </p>
    );
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface-subtle p-4">
        <p className="text-sm text-fg-muted">Sending to</p>
        <p className="text-lg font-bold text-fg-heading">{preview.recipient.accountName}</p>
        <p className="text-sm text-fg-muted">
          {preview.recipient.bankName} {preview.recipient.accountNumber}
        </p>
      </div>
      <ChargeSummary charges={preview.charges} />
      <dl className="num grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-fg-muted">In your wallet to spend</dt>
        <dd className={preview.enough ? "text-right text-fg" : "text-right font-semibold text-danger-fg"}>
          {formatNaira(preview.balanceKobo)}
        </dd>
      </dl>
      {!preview.enough && (
        <FormAlert title="Your wallet doesn't cover this.">
          <p>Top up the wallet from Finance, then pay. It stays owed until then.</p>
        </FormAlert>
      )}
      {problem && <FormAlert title={problem.message} />}
      <label className="flex items-start gap-3 text-sm text-fg">
        <input
          type="checkbox"
          className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I&apos;ve checked <strong>{preview.recipient.accountName}</strong> is who I mean to pay. A transfer can&apos;t
          be taken back.
        </span>
      </label>
      <div className="grid gap-2">
        <Button
          size="lg"
          fullWidth
          loading={sending}
          disabled={!confirmed || !preview.enough}
          reason={
            !preview.enough
              ? "Your wallet doesn't cover this. Top it up first."
              : "Tick the box to say you've checked who you're paying."
          }
          onClick={() => void send()}
        >
          <Send /> Send {formatNaira(preview.amountKobo)}
        </Button>
        <Button variant="ghost" fullWidth disabled={sending} onClick={onCancel}>
          Not now
        </Button>
      </div>
    </div>
  );
}
