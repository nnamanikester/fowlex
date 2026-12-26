"use client";

import * as React from "react";

import { FormAlert } from "@/components/auth";
import { PageHeader } from "@/components/kit";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { Board } from "./board";

/**
 * The Treasury overview (plan step 7.6): the balance row, Paystack beside the platform wallet with
 * their difference (amber, with Reconcile, when it isn't nothing); what needs a look (money waiting
 * for Paystack, the reconcile); Fowlex's own money with one Withdraw; the accounts it uses, each with
 * Change; and both ledgers. Every change opens its own sheet.
 */
export function TreasuryBoard({ header }: { header?: React.ReactNode } = {}) {
  const [view, setView] = React.useState<TreasuryView | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const load = React.useCallback(async () => {
    try {
      setView(await authRequest<TreasuryView>("/api/treasury", "GET"));
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    authRequest<TreasuryView>("/api/treasury", "GET")
      .then((v) => live && setView(v))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      {header ?? (
        <PageHeader
          title="Treasury"
          description="Fowlex's Paystack balance beside the platform wallet that mirrors it. The difference should be nothing."
        />
      )}
      {failure && <FormAlert title={failure.message} />}
      {view ? <Board view={view} reload={load} /> : !failure && <p className="text-sm text-fg-muted">Loading…</p>}
    </div>
  );
}
