"use client";

import * as React from "react";

import { bankLine, useOwnWithdrawal } from "../own-withdrawal-panel";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { type Open, when } from "./helpers";

/** The accounts Treasury uses, each as it is now with Change; the one-time and test actions after. */
export function Accounts({
  view,
  own,
  money,
  onOpen,
}: {
  view: TreasuryView;
  own: ReturnType<typeof useOwnWithdrawal>["own"];
  money: (m: number) => string;
  onOpen: (o: Open) => void;
}) {
  const rows: {
    label: string;
    value: React.ReactNode;
    note?: string;
    action?: { label: string; aria: string; open: Open };
  }[] = [
    {
      label: "Company bank account",
      value: own ? (bankLine(own) ?? <span className="text-fg-muted">Not set</span>) : "…",
      note: own?.bankReadyAt
        ? `Withdrawals start ${when(own.bankReadyAt)}.`
        : own?.bank
          ? `Set by ${own.bank.setByName}.`
          : undefined,
      action: own?.can
        ? { label: own.bank ? "Change" : "Set", aria: "Change the company bank account", open: "bank" }
        : undefined,
    },
    {
      label: "Your withdrawal PIN",
      value: own ? own.pinSet ? "Set" : <span className="text-fg-muted">Not set</span> : "…",
      action: own?.can
        ? { label: own.pinSet ? "Reset" : "Set", aria: "Change your withdrawal PIN", open: "pin" }
        : undefined,
    },
    {
      label: "Funding account",
      value: view.funding ? (
        <>
          {view.funding.accountName}, {view.funding.bankName} <span className="num">{view.funding.accountNumber}</span>
        </>
      ) : (
        <span className="text-fg-muted">Not set</span>
      ),
      note: "The top-up account the Paystack Dashboard shows.",
      action: view.can.change
        ? { label: view.funding ? "Change" : "Set", aria: "Change the funding account", open: "funding" }
        : undefined,
    },
    {
      label: "Wallets",
      value: view.opening ? (
        `Opened ${when(view.opening.at)} by ${view.opening.byName}`
      ) : (
        <span className="text-fg-muted">Not opened yet</span>
      ),
      note: view.opening
        ? `At ${money(view.opening.paystackKobo)} in Paystack${
            view.opening.businessId
              ? `; ${money(view.opening.businessKobo)} opened the farm's wallet that kept the book`
              : ""
          }.`
        : view.can.open
          ? "Once: sets the platform wallet to Paystack's balance."
          : "A super admin opens them.",
      action:
        !view.opening && view.can.open
          ? { label: "Open the wallets", aria: "Open the wallets", open: "opening" }
          : undefined,
    },
  ];
  return (
    <Panel label="Accounts" title="Accounts" description="What Treasury uses, as it is now.">
      <dl className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 text-sm">
              <dt className="text-xs font-semibold text-fg-muted">{r.label}</dt>
              <dd className="text-fg">{r.value}</dd>
              {r.note && <dd className="text-xs text-fg-muted">{r.note}</dd>}
            </div>
            {r.action && (
              <Button size="sm" variant="ghost" aria-label={r.action.aria} onClick={() => onOpen(r.action!.open)}>
                {r.action.label}
              </Button>
            )}
          </div>
        ))}
        {view.can.testMoney && (
          <div className="flex items-center justify-between gap-3 pt-3">
            <div className="text-sm">
              <dt className="text-xs font-semibold text-fg-muted">Test money</dt>
              <dd className="text-xs text-fg-muted">The simulator only: money into Fowlex&apos;s Paystack.</dd>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onOpen("test")}>
              Add test money
            </Button>
          </div>
        )}
      </dl>
    </Panel>
  );
}
