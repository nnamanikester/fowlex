"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";

import { day } from "./helpers";
import { type BillingPageData } from "./types";
import { WHY } from "@/lib/offline/online-only";

/** A change waiting for the renewal, with the way to keep things as they are. */
export function Pending({ pending }: { pending: NonNullable<BillingPageData["pending"]> }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3">
      <p className="min-w-0 flex-1 text-sm text-fg">
        <span className="font-semibold">
          Changing to {pending.plan}, {pending.interval}, {pending.farms} farm{pending.farms === 1 ? "" : "s"}
        </span>
        <span className="text-fg-muted">{pending.at ? ` on ${day(pending.at)}.` : " at the renewal."}</span>
      </p>
      <Button
        needsSignal={WHY.money}
        size="sm"
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await authRequest("/api/billing/change", "DELETE", {});
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        Keep my plan
      </Button>
    </div>
  );
}
