import { Suspense } from "react";
import type { Metadata } from "next";

import { WalletWithdraw } from "./_components/wallet-withdraw";
import { RequireFeature } from "../_components/require-feature";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import { requireUser } from "@/lib/auth/current-user";
import { settleWallets } from "@/lib/wallets/jobs";
import { walletSummary } from "@/lib/wallets/service";

export const metadata: Metadata = { title: "Wallet" };

/** The business's wallet (owners and finance, online_payments): what's in it, top up, and withdraw. */
export default function WalletPage({ searchParams }: PageProps<"/wallet">) {
  return (
    <RequirePermission permission="wallet.read">
      <RequireFeature feature="online_payments">
        <PageHeader
          title="Wallet"
          description="Money customers pay online lands here. Top up, and withdraw to the business's bank."
        />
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
  const wallet = await walletSummary(user.businessId);
  const topup = (await searchParams).topup;
  return (
    <div className="space-y-6">
      <WalletPanel wallet={wallet} canTopUp returned={typeof topup === "string" ? topup : null} />
      <WalletWithdraw />
    </div>
  );
}
