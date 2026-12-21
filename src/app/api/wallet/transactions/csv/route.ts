import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { csvDownload } from "@/lib/csv-stream";
import { sortAsk } from "@/lib/paging";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import {
  categoryLabel,
  WALLET_SORTS,
  type WalletLine,
  walletFiltersOf,
  walletPage,
  walletRange,
} from "@/lib/wallets/statement";

/**
 * Every movement of the wallet the filters, search and order match (the wallet table's own
 * `?from&to&kind&direction&q&sort&dir`), as CSV: the table's Export, every page of it.
 */
export const GET = apiRoute(async (request: Request) => {
  const user = await requirePermission("wallet.read");
  await requireFeatureOrPaused("online_payments");
  const params = new URL(request.url).searchParams;
  const sort = sortAsk(params, WALLET_SORTS);
  const filters = walletFiltersOf(params);
  // Refused before the download starts, not half way through it.
  const range = walletRange(filters);
  await walletPage(user.businessId, { ...filters, ...range }, { page: 1, size: 1 });
  return csvDownload({
    filename: `fowlex-wallet ${range.from} to ${range.to}`,
    header: ["When", "What", "Kind", "Status", "Reference", "Amount", "Charges", "In or out", "Balance after"],
    line: (l: WalletLine) => [
      l.at,
      l.purpose || categoryLabel(l.category),
      categoryLabel(l.category),
      l.status,
      l.reference,
      l.amount / 100,
      l.charge / 100,
      l.net / 100,
      l.balanceAfter === null ? null : l.balanceAfter / 100,
    ],
    read: async (ask) => (await walletPage(user.businessId, { ...filters, ...range }, ask, undefined, sort)).rows,
  });
});
