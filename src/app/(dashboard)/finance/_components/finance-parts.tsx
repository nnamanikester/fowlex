import { FinanceOnPhone, WalletCardOnPhone } from "./finance-on-phone";
import { WalletPromo } from "@/components/wallet/wallet-promo";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { moneyScopeOf } from "@/lib/farms/service";
import { financeAnalytics } from "@/lib/finance/analytics";
import { loadEntitlements } from "@/lib/page-data";
import { allows } from "@/lib/plans/entitlements";
import { reportFarm } from "@/lib/reports/build";
import { settleWallets } from "@/lib/wallets/jobs";
import { walletSummary } from "@/lib/wallets/service";

/**
 * Finance's parts (17.8): the wallet card (which first settles payments whose webhook never came,
 * asking Paystack) and the finance board, each on its own, so profit and loss shows while the
 * wallet checks Paystack. Each is kept on the phone as it's drawn, to open with no signal (18.11).
 */
export async function WalletPart({ user }: { user: CurrentUser }) {
  const online = allows(await loadEntitlements(user.businessId), "online_payments");
  if (!online) return <WalletPromo canChangePlan={can(user.role, "settings.manage")} />;
  // Anything paid whose webhook never came is settled before the wallet is shown (cheap: only this
  // business's waiting payments, and nothing to do when there are none).
  await settleWallets(new Date(), { businessId: user.businessId }).catch(() => undefined);
  return <WalletCardOnPhone wallet={await walletSummary(user.businessId)} at={new Date().toISOString()} />;
}

/** Profit and loss, money in and out, where it goes, who owes whom and the cash ahead. */
export async function FinancePart({
  user,
  today,
  period,
  asked,
}: {
  user: CurrentUser;
  today: string;
  period: PeriodRange;
  /** The period as asked, when it was widened to whole months. */
  asked: PeriodRange | null;
}) {
  const scope = await moneyScopeOf(user);
  const [data, farm] = await Promise.all([financeAnalytics(scope, period, today), reportFarm(scope)]);
  return (
    <FinanceOnPhone
      data={data}
      asked={asked}
      farmName={scope.farmId ? farm : null}
      period={{ from: period.from, to: period.to }}
      farm={user.allFarms ? null : user.farmId}
      at={new Date().toISOString()}
    />
  );
}
