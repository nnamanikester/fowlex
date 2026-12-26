"use client";

import * as React from "react";
import { Wallet } from "lucide-react";

import { useConsole } from "../../../../_components/console-context";
import { FundBusinessSheet } from "../../../treasury/_components/fund-business-sheet";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import type { BusinessProfile } from "@/lib/admin/business-profile";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

import { day } from "./helpers";

export function WalletTab({
  profile,
  business,
  onFunded,
}: {
  profile: BusinessProfile;
  business: { id: string; name: string };
  onFunded: () => Promise<void>;
}) {
  const { wallet, withdrawals } = profile;
  const { can, why } = useConsole();
  const [funding, setFunding] = React.useState(false);
  return (
    <>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          disabled={!can("wallet.fund")}
          reason={why("wallet.fund") ?? undefined}
          onClick={() => setFunding(true)}
        >
          Fund the wallet
        </Button>
      </div>
      <FundBusinessSheet
        open={funding}
        business={business}
        onClose={() => setFunding(false)}
        onDone={async ({ amountKobo }) => {
          done(`${formatNaira(amountKobo)} added to ${business.name}'s wallet.`);
          await onFunded();
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Balance", wallet.balance],
          ["Set aside", wallet.held],
          ["Available", wallet.available],
        ].map(([label, kobo]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-xs text-fg-muted">{label}</p>
            <p className="num mt-1 text-xl font-extrabold text-fg-heading">{formatNaira(kobo as number)}</p>
          </div>
        ))}
      </div>
      <Panel label="Withdrawals" title="Withdrawals" description="How this business takes money out.">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-fg-muted">Bank account</dt>
            <dd className="text-fg">{withdrawals.bank ?? "None set"}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Finance may withdraw</dt>
            <dd className="text-fg">{withdrawals.financeMayWithdraw ? "Yes" : "No, owners only"}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Second owner approves above</dt>
            <dd className="text-fg">
              {withdrawals.approvalAboveKobo == null ? "Never needed" : formatNaira(withdrawals.approvalAboveKobo)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Freeze</dt>
            <dd className="text-fg">
              {withdrawals.frozen
                ? `Frozen ${day(withdrawals.frozen.at)} by ${withdrawals.frozen.byName}: ${withdrawals.frozen.reason}`
                : "Not frozen"}
            </dd>
          </div>
        </dl>
      </Panel>
      <Panel
        label="Wallet lines"
        title="Latest movements"
        description={`${wallet.mode === "live" ? "Live" : "Test"} money, newest first.`}
        flush
      >
        {wallet.lines.length ? (
          <ul className="divide-y divide-line">
            {wallet.lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold capitalize text-fg">{l.purpose || l.category}</span>
                  <span className="block truncate font-mono text-xs text-fg-subtle">{l.reference}</span>
                </span>
                <span className="text-right">
                  <span
                    className={cn("num block font-semibold", l.direction === "credit" ? "text-success-fg" : "text-fg")}
                  >
                    {l.direction === "credit" ? "+" : "−"}
                    {formatNaira(l.amount)}
                  </span>
                  <span className="block text-xs text-fg-subtle">{l.status}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Wallet />}
            title="No movements yet"
            description="Payments in and withdrawals out show here."
          />
        )}
      </Panel>
    </>
  );
}
