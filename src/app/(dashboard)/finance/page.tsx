import { Suspense } from "react";
import type { Metadata } from "next";

import { FinanceBoard } from "./_components/finance-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { WalletPanel } from "@/components/wallet/wallet-panel";
import { WalletPromo } from "@/components/wallet/wallet-promo";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { readRange, wholeMonths } from "@/lib/analytics/period";
import { financeAnalytics } from "@/lib/finance/analytics";
import { moneyScopeOf } from "@/lib/farms/service";
import { reportFarm } from "@/lib/reports/build";
import { loadEntitlements, requestToday } from "@/lib/page-data";
import { allows } from "@/lib/plans/entitlements";
import { settleWallets } from "@/lib/wallets/jobs";
import { walletSummary } from "@/lib/wallets/service";

export const metadata: Metadata = { title: "Finance" };

export default function FinancePage({ searchParams }: PageProps<"/finance">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        title="Finance"
        description="Profit and loss, money in and out, where it goes, who owes whom, and the cash ahead: for the farm in view, or every farm."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Finance searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Finance({ searchParams }: Pick<PageProps<"/finance">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const asked = readRange(await searchParams, today);
  // Profit and loss shares the farm's costs out month by month: a part month can't be cut.
  const period = wholeMonths(asked, today);
  const widened = period.from !== asked.from || period.to !== asked.to;
  const scope = await moneyScopeOf(user);
  const online = allows(await loadEntitlements(user.businessId), "online_payments");
  // Anything paid whose webhook never came is settled before the wallet is shown (cheap: only this
  // business's waiting payments, and nothing to do when there are none).
  if (online) await settleWallets(new Date(), { businessId: user.businessId }).catch(() => undefined);
  const [data, farm, wallet] = await Promise.all([
    financeAnalytics(scope, period, today),
    reportFarm(scope),
    online ? walletSummary(user.businessId) : null,
  ]);
  const topup = (await searchParams).topup;
  return (
    <div className="space-y-6">
      {wallet ? (
        <WalletPanel
          wallet={wallet}
          canTopUp={user.role === "owner" || user.role === "finance"}
          returned={typeof topup === "string" ? topup : null}
        />
      ) : (
        <WalletPromo canChangePlan={can(user.role, "settings.manage")} />
      )}
      <FinanceBoard data={data} asked={widened ? asked : null} farmName={scope.farmId ? farm : null} />
    </div>
  );
}
