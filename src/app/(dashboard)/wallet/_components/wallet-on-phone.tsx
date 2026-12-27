"use client";

import type * as React from "react";

import { WalletTransactions } from "./wallet-transactions";
import { StatCard } from "@/components/kit";
import { Snapshotted } from "@/components/offline/snapshot-part";
import { formatMoney } from "@/lib/money";
import type { WalletOverview } from "@/lib/wallets/statement";

/*
 * The wallet as this phone last saw it (docs/offline.md, "Money pages, reports and forecasts"): its
 * figures and movements kept as they're drawn; with no signal, what was kept, "As of 09:14". Top up,
 * Withdraw and the statements need a signal.
 */

/** What's in the wallet, held, can be spent, and in and out this month. */
export function WalletFigures({ wallet }: { wallet: WalletOverview }) {
  const money = (minor: number) => formatMoney(minor, wallet.currency);
  return (
    <section aria-label="Wallet figures" className="grid gap-4 sm:grid-cols-3">
      <StatCard label="In the wallet" value={money(wallet.balance)} />
      <StatCard label="Held" value={money(wallet.held)} hint={wallet.held ? "On its way out" : "Nothing on its way"} />
      <StatCard label="Can be spent" value={money(wallet.available)} />
      <StatCard label="In this month" value={money(wallet.monthIn)} hint="After charges" />
      <StatCard label="Out this month" value={money(wallet.monthOut)} hint="With charges" />
    </section>
  );
}

export function WalletFiguresOnPhone({ wallet, at }: { wallet: WalletOverview; at: string }) {
  return (
    <Snapshotted snapshot={{ part: "wallet.figures" }} live={wallet} at={at}>
      {(w) => <WalletFigures wallet={w} />}
    </Snapshotted>
  );
}

type Movements = React.ComponentProps<typeof WalletTransactions>;

export function WalletTransactionsOnPhone({ at, ...list }: Movements & { at: string }) {
  return (
    <Snapshotted
      snapshot={{
        part: "wallet.movements",
        args: {
          from: list.range.from,
          to: list.range.to,
          kind: list.kind,
          direction: list.direction,
          page: list.lines.page,
        },
      }}
      live={list}
      at={at}
      quiet
    >
      {(l) => <WalletTransactions {...l} />}
    </Snapshotted>
  );
}
