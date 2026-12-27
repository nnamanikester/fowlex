"use client";

import * as React from "react";

import { FormAlert } from "@/components/auth";
import { PageHeader, PageSkeleton } from "@/components/kit";
import { asProblem } from "@/lib/auth/client";
import { useConsolePart } from "@/lib/queries/admin";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { Board } from "./board";

/**
 * The Treasury overview (plan step 7.6): the balance row, Paystack beside the platform wallet with
 * their difference (amber, with Reconcile, when it isn't nothing); what needs a look (money waiting
 * for Paystack, the reconcile); Fowlex's own money with one Withdraw; the accounts it uses, each with
 * Change; and both ledgers. Every change opens its own sheet.
 */
export function TreasuryBoard({ header }: { header?: React.ReactNode } = {}) {
  // The treasury by its own request (17.12): a change fetches it afresh.
  const treasury = useConsolePart<TreasuryView>("treasury", "/api/treasury");
  const view = treasury.data ?? null;
  const failure = treasury.error ? asProblem(treasury.error) : null;
  const load = React.useCallback(async () => void (await treasury.refetch()), [treasury]);

  return (
    <div className="space-y-6">
      {header ?? (
        <PageHeader
          title="Treasury"
          description="Fowlex's Paystack balance beside the platform wallet that mirrors it. The difference should be nothing."
        />
      )}
      {failure && <FormAlert title={failure.message} />}
      {view ? <Board view={view} reload={load} /> : !failure && <PageSkeleton title={false} cards={3} />}
    </div>
  );
}
