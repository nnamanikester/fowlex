import { cache } from "react";

import { WalletTransactions } from "./wallet-transactions";
import { StatCard } from "@/components/kit";
import { TopUp } from "@/components/wallet/wallet-panel";
import type { CurrentUser } from "@/lib/auth/current-user";
import { formatMoney } from "@/lib/money";
import { feePayerOf } from "@/lib/money/schedule";
import { oneParam, pageParam, sortParam } from "@/lib/paging";
import { settleWallets } from "@/lib/wallets/jobs";
import { WALLET_SORTS, walletOverview, walletPage, type walletRange } from "@/lib/wallets/statement";

/**
 * The wallet's parts (17.8): its figures, Top up and its movements, each on its own. Anything paid
 * or sent whose webhook never came is settled first, once a request, whichever part asks.
 */
type Props = { user: CurrentUser };

const settled = cache(async (businessId: string) => {
  await settleWallets(new Date(), { businessId }).catch(() => undefined);
});
const overviewOf = cache(async (businessId: string) => {
  await settled(businessId);
  return walletOverview(businessId);
});

/** Top up, in the header: in the wallet's own currency, with who pays Paystack's fee. */
export async function TopUpPart({ user, returned }: Props & { returned: string | null }) {
  const [wallet, feePaidBy] = await Promise.all([overviewOf(user.businessId), feePayerOf(user.businessId)]);
  return <TopUp currency={wallet.currency} feePaidBy={feePaidBy} returned={returned} />;
}

/** What's in the wallet, held, can be spent, and in and out this month. */
export async function FiguresPart({ user }: Props) {
  const wallet = await overviewOf(user.businessId);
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

/** Every movement with its charges, a page at a time, as the address asks. */
export async function TransactionsPart({
  user,
  query,
  range,
  kind,
  direction,
}: Props & {
  query: Record<string, string | string[] | undefined>;
  range: ReturnType<typeof walletRange>;
  kind: string;
  direction: string;
}) {
  const [wallet, lines] = await Promise.all([
    overviewOf(user.businessId),
    settled(user.businessId).then(() =>
      walletPage(
        user.businessId,
        {
          ...range,
          kind: kind || undefined,
          direction: direction === "credit" || direction === "debit" ? direction : undefined,
          q: oneParam(query.q),
        },
        { page: pageParam(query.page), size: 50 },
        undefined,
        sortParam(query.sort, query.dir, WALLET_SORTS),
      ),
    ),
  ]);
  return (
    <WalletTransactions currency={wallet.currency} lines={lines} range={range} kind={kind} direction={direction} />
  );
}
