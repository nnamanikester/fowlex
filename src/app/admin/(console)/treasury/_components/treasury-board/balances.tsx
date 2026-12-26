"use client";

import * as React from "react";
import { RefreshCw, Scale } from "lucide-react";

import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";
import { cn } from "@/lib/utils";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { when } from "./helpers";

export function Balances({
  view,
  money,
  reload,
  onReconcile,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  reload: () => Promise<void>;
  onReconcile: () => void;
}) {
  const [syncing, setSyncing] = React.useState(false);
  const d = view.differenceKobo;
  const off = d !== null && d !== 0;
  return (
    <Panel
      label="Balances"
      title={`Balances (${view.mode})`}
      description={view.syncedAt ? `Paystack last checked ${when(view.syncedAt)}.` : "Paystack not checked yet."}
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={syncing}
          onClick={async () => {
            setSyncing(true);
            await authRequest("/api/treasury/sync", "POST").catch(() => undefined);
            await reload();
            setSyncing(false);
          }}
        >
          <RefreshCw /> Check Paystack now
        </Button>
      }
    >
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div>
          <dt className="text-xs font-semibold text-fg-muted">In Paystack now</dt>
          <dd className="num text-xl font-bold text-fg-heading">
            {view.paystackKobo === null ? "–" : money(view.paystackKobo)}
          </dd>
          <dd className="text-xs text-fg-muted">{view.paystackError ?? `${view.paystack} keys`}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-fg-muted">Platform wallet</dt>
          <dd className="num text-xl font-bold text-fg-heading">{money(view.platformKobo)}</dd>
          <dd className="text-xs text-fg-muted">Mirrors Paystack</dd>
        </div>
        <div
          className={cn(
            "-m-2 rounded-xl p-2",
            off && "border border-warning-line bg-warning-subtle",
            d === 0 && "border border-success-line bg-success-subtle",
          )}
        >
          <dt className="text-xs font-semibold text-fg-muted">Difference</dt>
          <dd className={cn("num text-xl font-bold", off ? "text-warning-fg" : "text-fg-heading")}>
            {d === null ? "–" : money(d)}
          </dd>
          <dd className={cn("text-xs", off ? "text-warning-fg" : d === 0 ? "text-success-fg" : "text-fg-muted")}>
            {d === 0
              ? "They match"
              : d === null
                ? "Paystack didn't answer"
                : `They don't match: Paystack has ${money(Math.abs(d))} ${d > 0 ? "more" : "less"}.`}
          </dd>
          {off && (
            <dd className="mt-2">
              <Button size="sm" variant="secondary" onClick={onReconcile}>
                <Scale aria-hidden /> Reconcile
              </Button>
            </dd>
          )}
        </div>
        <div>
          <dt className="text-xs font-semibold text-fg-muted">Businesses hold</dt>
          <dd className="num text-xl font-bold text-fg-heading">{money(view.heldKobo)}</dd>
          <dd className="text-xs text-fg-muted">
            {view.inFlightKobo ? `${money(view.inFlightKobo)} of it on its way out` : "Owed to businesses"}
          </dd>
        </div>
      </dl>
    </Panel>
  );
}
