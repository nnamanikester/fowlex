"use client";

import * as React from "react";
import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Field, FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import type { PayoutView } from "@/lib/payouts/service";

/** Where the latest transfer stands, with an OTP box or a check button when it needs one. */
export function TransferStatus({
  payout,
  canPay,
  onChange,
}: {
  payout: PayoutView;
  canPay: boolean;
  onChange: () => Promise<void>;
}) {
  const [otp, setOtp] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<AuthError | null>(null);
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setProblem(null);
    try {
      const after = await apiRequest<PayoutView>(path, "POST", body);
      if (after?.status === "success")
        toast.success(`${formatNaira(after.amountKobo)} sent to ${after.recipient.accountName}.`);
      await onChange();
    } catch (e) {
      setProblem(e as AuthError);
    } finally {
      setBusy(false);
    }
  };

  const to = `${payout.recipient.accountName}, ${payout.recipient.bankName} ${payout.recipient.accountNumber}`;
  if (payout.status === "success")
    return (
      <p className="flex items-start gap-2 rounded-xl border border-success-line bg-success-subtle px-3 py-2.5 text-sm text-fg">
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden />
        <span>
          Sent to {to}. Paystack&apos;s fee: {formatNaira(payout.feeKobo)}.
        </span>
      </p>
    );
  if (payout.status === "failed" || payout.status === "reversed")
    return (
      <p className="flex items-start gap-2 rounded-xl border border-danger-line bg-danger-subtle px-3 py-2.5 text-sm text-fg">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-fg" aria-hidden />
        <span>
          {payout.failure || "The transfer didn't go through."} {canPay && "You can pay again."}
        </span>
      </p>
    );
  return (
    <div className="space-y-3 rounded-xl border border-info-line bg-info-subtle p-3 text-sm">
      <p className="flex items-start gap-2 text-fg">
        <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-info-fg" aria-hidden />
        <span>
          {payout.status === "otp"
            ? `Paystack sent an OTP to release ${formatNaira(payout.amountKobo)} to ${to}.`
            : `${formatNaira(payout.amountKobo)} is on its way to ${to}. It updates when the bank confirms.`}
        </span>
      </p>
      {problem && <FormAlert title={problem.message} />}
      {canPay && payout.status === "otp" && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(`/api/payouts/${payout.id}/otp`, { otp });
          }}
        >
          <Field id="otp" label="OTP">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                autoComplete="one-time-code"
                className="num tracking-widest"
                maxLength={8}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              />
            )}
          </Field>
          <Button
            type="submit"
            loading={busy}
            disabled={otp.length < 4}
            reason="Type the OTP Paystack sent first."
            className="mb-0.5"
          >
            Send
          </Button>
        </form>
      )}
      {canPay && payout.status === "pending" && (
        <Button
          changes
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={() => void act(`/api/payouts/${payout.id}/check`)}
        >
          <RefreshCw /> Check with Paystack
        </Button>
      )}
    </div>
  );
}
