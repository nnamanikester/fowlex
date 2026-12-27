"use client";

import { FinanceBoard } from "./finance-board";
import { Snapshotted } from "@/components/offline/snapshot-part";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import type { DayRange } from "@/lib/analytics/period";
import type { FinanceAnalytics } from "@/lib/finance/analytics";
import type { WalletSummary } from "@/lib/wallets/service";

/*
 * Finance as this phone last saw it (docs/offline.md, "Money pages, reports and forecasts"): with a
 * signal each part draws the server's data and keeps it; with none, what was kept, "As of 09:14".
 */
type Where = { farm: string | null; at: string };

export function FinanceOnPhone({
  data,
  asked,
  farmName,
  period,
  farm,
  at,
}: Where & { data: FinanceAnalytics; asked: DayRange | null; farmName: string | null; period: DayRange }) {
  return (
    <Snapshotted
      snapshot={{ farm, part: "finance.board", args: { from: period.from, to: period.to } }}
      live={{ data, asked, farmName }}
      at={at}
    >
      {(d) => <FinanceBoard data={d.data} asked={d.asked} farmName={d.farmName} />}
    </Snapshotted>
  );
}

export function WalletCardOnPhone({ wallet, at }: { wallet: WalletSummary; at: string }) {
  return (
    <Snapshotted snapshot={{ part: "finance.wallet" }} live={wallet} at={at}>
      {(w) => <WalletPanel wallet={w} />}
    </Snapshotted>
  );
}
