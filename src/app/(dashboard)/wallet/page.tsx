import { Suspense } from "react";
import type { Metadata } from "next";

import { WalletTransactions } from "./_components/wallet-transactions";
import { WalletWithdraw } from "./_components/wallet-withdraw";
import { RequireFeature } from "../_components/require-feature";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, StatCard } from "@/components/kit";
import { TopUp } from "@/components/wallet/wallet-panel";
import { requireUser } from "@/lib/auth/current-user";
import { formatMoney } from "@/lib/money";
import { feePayerOf } from "@/lib/money/schedule";
import { settleWallets } from "@/lib/wallets/jobs";
import { walletLines, walletOverview } from "@/lib/wallets/statement";

export const metadata: Metadata = { title: "Wallet" };

/**
 * The business's wallet (owners and finance, `online_payments`): what's in it, what's held and what
 * can be spent, money in and out this month, Top up and Withdraw (with the bank account), and every
 * movement with its charges, with statements for any days as PDF or CSV.
 */
export default function WalletPage({ searchParams }: PageProps<"/wallet">) {
  return (
    <RequirePermission permission="wallet.read">
      <RequireFeature feature="online_payments">
        <Suspense fallback={<PageSkeleton />}>
          <Wallet searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Wallet({ searchParams }: Pick<PageProps<"/wallet">, "searchParams">) {
  const user = await requireUser();
  // Anything paid or sent whose webhook never came is settled before the wallet is shown.
  await settleWallets(new Date(), { businessId: user.businessId }).catch(() => undefined);
  const [wallet, lines, feePaidBy] = await Promise.all([
    walletOverview(user.businessId),
    walletLines(user.businessId),
    feePayerOf(user.businessId),
  ]);
  const money = (minor: number) => formatMoney(minor, wallet.currency);
  const topup = (await searchParams).topup;
  return (
    <>
      <PageHeader
        help="/wallet"
        title="Wallet"
        description="Money customers pay online lands here, less the charges on it. Top up, pay from it, and withdraw to the business's bank."
        actions={
          <TopUp currency={wallet.currency} feePaidBy={feePaidBy} returned={typeof topup === "string" ? topup : null} />
        }
      />
      <div className="space-y-6">
        <section aria-label="Wallet figures" className="grid gap-4 sm:grid-cols-3">
          <StatCard label="In the wallet" value={money(wallet.balance)} />
          <StatCard
            label="Held"
            value={money(wallet.held)}
            hint={wallet.held ? "On its way out" : "Nothing on its way"}
          />
          <StatCard label="Can be spent" value={money(wallet.available)} />
          <StatCard label="In this month" value={money(wallet.monthIn)} hint="After charges" />
          <StatCard label="Out this month" value={money(wallet.monthOut)} hint="With charges" />
        </section>
        <WalletWithdraw />
        <WalletTransactions currency={wallet.currency} initial={lines} month={wallet.month} />
      </div>
    </>
  );
}
