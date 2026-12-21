import type { ContractRow } from "./analytics";
import { STATUS_LABELS } from "./rules";
import type { CsvValue } from "@/lib/csv";

/** Which side is falling short of a contract, in a few words; null when both are keeping it. */
export function shortfall(r: ContractRow) {
  const f = r.fulfilment;
  if (!f) return null;
  const farm = f.farm.state === "behind";
  const customer = f.customer.state === "behind";
  return farm && customer ? "Both behind" : farm ? f.farm.headline : customer ? f.customer.headline : null;
}

/** The contract list as a CSV (GET /api/contracts/csv): the table's columns, every contract the filters match. */
export const CONTRACT_CSV_HEADER = [
  "Contract",
  "Status",
  "Price (₦)",
  "Minimum",
  "Runs",
  "Delivered",
  "Keeping",
  "Owed (₦)",
];

export function contractCsvLine(r: ContractRow): CsvValue[] {
  return [
    `${r.customerName} ${r.number}`,
    STATUS_LABELS[r.status],
    r.priceKobo / 100,
    r.minBirds ? `${r.minBirds} a ${r.minPer}` : "",
    `${r.startDate} to ${r.terminatedOn ?? r.endDate}`,
    r.fulfilment?.deliveredToDate ?? null,
    r.status !== "active" ? "" : (shortfall(r) ?? "Both sides"),
    (r.fulfilment?.outstandingKobo ?? 0) / 100,
  ];
}
