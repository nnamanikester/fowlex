import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { askContractFilters, type ContractRow, contractList } from "@/lib/contracts/analytics";
import { CONTRACT_CSV_HEADER, contractCsvLine } from "@/lib/contracts/csv";
import { CONTRACT_SORTS } from "@/lib/contracts/sorts";
import { csvDownload } from "@/lib/csv-stream";
import { today as lagosToday } from "@/lib/dates";
import { sortAsk } from "@/lib/paging";
import { requireFeature } from "@/lib/plans/guard";

/**
 * Every contract the list's filters, search and order match (the Contracts table's Export), as a
 * CSV read a batch at a time: the same `q`, `status`, `health` and `sort` as the screen.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.read");
  await requireFeature("contracts");
  const params = new URL(request.url).searchParams;
  const filters = askContractFilters(params);
  const sort = sortAsk(params, CONTRACT_SORTS);
  const today = lagosToday();
  return csvDownload({
    filename: "fowlex-contracts",
    header: CONTRACT_CSV_HEADER,
    line: (row: ContractRow) => contractCsvLine(row),
    read: async (ask) => (await contractList(actor.businessId, { today, filters, ask, sort })).rows,
  });
});
