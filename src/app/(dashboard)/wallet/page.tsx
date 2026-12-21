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
import { oneParam, pageParam, sortParam } from "@/lib/paging";
import { WALLET_SORTS, walletOverview, walletPage, walletRange } from "@/lib/wallets/statement";

export const metadata: Metadata = { title: "Wallet" };

/**
 * The business's wallet (owners and finance, `online_payments`): what's in it, what's held and what
 * can be spent, money in and out this month, Top up and Withdraw (with the bank account), and every
 * movement with its charges, with statements for any days as PDF or CSV. While Fowlex has paused
 * online payments (Settings → Features) the wallet still shows and its money can still be withdrawn;
 * Top up waits.
 */
export default function WalletPage({ searchParams }: PageProps<"/wallet">) {
  return (
    <RequirePermission permission="wallet.read">
      <RequireFeature
        feature="online_payments"
        whilePaused={
          <Suspense fallback={<PageSkeleton />}>
            <Wallet searchParams={searchParams} paused />
          </Suspense>
        }
      >
        <Suspense fallback={<PageSkeleton />}>
          <Wallet searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Wallet({
  searchParams,
  paused = false,
}: Pick<PageProps<"/wallet">, "searchParams"> & { paused?: boolean }) {
  const user = await requireUser();
  // Anything paid or sent whose webhook never came is settled before the wallet is shown.
  await settleWallets(new Date(), { businessId: user.businessId }).catch(() => undefined);
  const params = await searchParams;
  const kind = oneParam(params.kind) ?? "";
  const direction = oneParam(params.direction) ?? "";
  // Days that can't be (typed into the address by hand) show this month instead.
  const range = (() => {
    try {
      return walletRange({ from: oneParam(params.from), to: oneParam(params.to) });
    } catch {
      return walletRange({});
    }
  })();
  const [wallet, lines, feePaidBy] = await Promise.all([
    walletOverview(user.businessId),
    walletPage(
      user.businessId,
      {
        ...range,
        kind: kind || undefined,
        direction: direction === "credit" || direction === "debit" ? direction : undefined,
        q: oneParam(params.q),
      },
      { page: pageParam(params.page), size: 50 },
      undefined,
      sortParam(params.sort, params.dir, WALLET_SORTS),
    ),
    feePayerOf(user.businessId),
  ]);
  const money = (minor: number) => formatMoney(minor, wallet.currency);
  const topup = params.topup;
  return (
    <>
      <PageHeader
        help="/wallet"
        title="Wallet"
        description="Money customers pay online lands here, less the charges on it. Top up, pay from it, and withdraw to the business's bank."
        actions={
          paused ? undefined : (
            <TopUp
              currency={wallet.currency}
              feePaidBy={feePaidBy}
              returned={typeof topup === "string" ? topup : null}
            />
          )
        }
      />
      <div className="space-y-6">
        {paused && (
          <p role="status" className="rounded-xl border border-info-line bg-info-subtle px-3 py-2.5 text-sm text-fg">
            <strong className="font-semibold">Fowlex has paused online payments for now.</strong> Customers pay into
            your bank account meanwhile, and top-ups wait. The money in your wallet is still yours: you can withdraw it
            as usual.
          </p>
        )}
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
        <WalletTransactions currency={wallet.currency} lines={lines} range={range} kind={kind} direction={direction} />
      </div>
    </>
  );
}
