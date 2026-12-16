"use client";

import * as React from "react";
import { LoaderCircle, Send } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { Button } from "@/components/ui/button";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";

export type PayRunPreview = {
  people: { name: string; amountKobo: number }[];
  charges: Charges;
  availableKobo: number;
  enough: boolean;
};

/**
 * The confirm step before a month's pay goes out: who gets what, the charges on all of it (one
 * transfer each), and whether the wallet covers it. Nothing is sent until Send is tapped.
 */
export function PayRunSheet({
  runId,
  month,
  onClose,
  onConfirm,
}: {
  runId: string;
  month: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [preview, setPreview] = React.useState<PayRunPreview | null>(null);
  const [problem, setProblem] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    apiRequest<PayRunPreview>(`/api/payroll/${runId}/pay`, "GET").then(
      (p) => live && setPreview(p),
      (e) => live && setProblem(asProblem(e)),
    );
    return () => {
      live = false;
    };
  }, [runId]);

  const money = (m: number) => formatMoney(m, preview?.charges.currency ?? "NGN");
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay ${month}`}
      help={<HelpLink screen="sheet:pay-run" />}
      subtitle="From the wallet, through Paystack: one transfer each."
      footer={
        preview && (
          <Button
            size="lg"
            fullWidth
            disabled={!preview.enough}
            reason="Your wallet doesn't cover all of it. Top it up first."
            onClick={onConfirm}
          >
            <Send /> Send {money(preview.charges.total)}
          </Button>
        )
      }
    >
      {problem ? (
        <FormAlert title={problem.message} />
      ) : !preview ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Working out the charges…
        </p>
      ) : (
        <div className="space-y-5">
          <ul aria-label="Who gets paid" className="divide-y divide-line rounded-xl border border-line">
            {preview.people.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="text-fg">{p.name}</span>
                <span className="num font-semibold text-fg-heading">{money(p.amountKobo)}</span>
              </li>
            ))}
          </ul>
          <ChargeSummary charges={preview.charges} />
          <dl className="num grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-fg-muted">In your wallet to spend</dt>
            <dd className={preview.enough ? "text-right text-fg" : "text-right font-semibold text-danger-fg"}>
              {money(preview.availableKobo)}
            </dd>
          </dl>
          {!preview.enough && (
            <FormAlert title="Your wallet doesn't cover all of it.">
              <p>Top up the wallet from Finance, then pay. Everyone stays owed until then.</p>
            </FormAlert>
          )}
        </div>
      )}
    </Sheet>
  );
}
