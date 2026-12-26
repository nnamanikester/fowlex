"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";

import { day } from "./helpers";
import { type BillingPageData } from "./types";

/**
 * Stopping the subscription, kept quiet at the foot of the page: it runs to the end of the period
 * (or trial) paid for, then Fowlex reads only, every record kept and exportable. A cancellation
 * waiting for its day can be taken back.
 */
export function Cancel({ sub }: { sub: NonNullable<BillingPageData["subscription"]> }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const end = sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd;
  const when = end ? day(end) : "the end of the period";
  const send = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/billing/cancel", method, {});
      setAsking(false);
      router.refresh();
    } catch (error) {
      setProblem(asProblem(error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Cancel your subscription" className="px-1 text-sm">
      {problem && <FormAlert title={problem} />}
      {sub.cancelAtPeriodEnd ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4">
          <p className="text-fg">
            <span className="font-semibold">Your subscription ends on {when}.</span>{" "}
            <span className="text-fg-muted">
              Everything works until then. After, Fowlex reads only: every record kept, and you can export all of it.
            </span>
          </p>
          <Button size="sm" variant="secondary" loading={busy} onClick={() => send("DELETE")}>
            Keep my subscription
          </Button>
        </div>
      ) : asking ? (
        <div className="space-y-3 rounded-xl border border-line bg-surface px-5 py-4">
          <p className="text-fg">
            Everything keeps working until <span className="font-semibold">{when}</span>, and you won&apos;t be charged
            again. After that Fowlex reads only: every record is kept, and you can open and export all of it, for a
            year. Pay again at any time and everything comes back.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
              Keep it
            </Button>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => send("POST")}>
              Cancel on {when}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="link" size="sm" onClick={() => setAsking(true)}>
          Cancel your subscription
        </Button>
      )}
    </section>
  );
}
