"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";
import { WHY } from "@/lib/offline/online-only";

/**
 * Puts a card on file: a ₦50 check on Paystack, refunded at once. A trial that needs a card
 * starts then; any other subscription is renewed with it, so nothing lapses.
 */
export function AddCard({ waiting }: { waiting: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3">
      <p className="min-w-0 flex-1 text-sm text-fg-muted">
        {waiting
          ? "Your trial starts when you add a card. Paystack checks it with ₦50, given back at once."
          : "Add a card and renewals are paid with it, so nothing lapses. Paystack checks it with ₦50, given back at once."}
        {problem && <span className="mt-1 block text-danger-fg">{problem}</span>}
      </p>
      <Button
        needsSignal={WHY.money}
        size="sm"
        variant={waiting ? "primary" : "secondary"}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            const { url } = await authRequest<{ url: string }>("/api/billing/card", "POST", {});
            window.location.assign(url);
          } catch (error) {
            setProblem(asProblem(error).message);
            setBusy(false);
          }
        }}
      >
        Add a card
      </Button>
    </div>
  );
}
