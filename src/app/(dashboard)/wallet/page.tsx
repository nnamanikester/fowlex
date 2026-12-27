import { Suspense } from "react";
import type { Metadata } from "next";

import { FiguresPart, TopUpPart, TransactionsPart } from "./_components/wallet-parts";
import { WalletWithdraw } from "./_components/wallet-withdraw";
import { RequireFeature } from "../_components/require-feature";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part, StatCardSkeleton, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { oneParam } from "@/lib/paging";
import { walletRange } from "@/lib/wallets/statement";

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
  const topup = params.topup;
  return (
    <>
      <PageHeader
        help="/wallet"
        title="Wallet"
        description="Money customers pay online lands here, less the charges on it. Top up, pay from it, and withdraw to the business's bank."
        actions={
          paused ? undefined : (
            <Part fallback={null} label="Top up">
              <TopUpPart user={user} returned={typeof topup === "string" ? topup : null} />
            </Part>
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
        <Part
          fallback={
            <div className="grid gap-4 sm:grid-cols-3">
              {Array.from({ length: 5 }, (_, i) => (
                <StatCardSkeleton key={i} spark={false} />
              ))}
            </div>
          }
          label="The wallet's figures"
        >
          <FiguresPart user={user} />
        </Part>
        <WalletWithdraw />
        <Part fallback={<TableSkeleton rows={8} />} label="The wallet's movements">
          <TransactionsPart user={user} query={params} range={range} kind={kind} direction={direction} />
        </Part>
      </div>
    </>
  );
}
