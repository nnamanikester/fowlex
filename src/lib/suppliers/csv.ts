import type { SupplierRow } from "./analytics";
import { SUPPLY_LABELS } from "./rules";
import type { CsvValue } from "@/lib/csv";

/**
 * The supplier list as a CSV (GET /api/suppliers/csv): the table's columns, every supplier the
 * filters match. The money columns only for those who see money.
 */
export function supplierCsvHeader(money: boolean) {
  return [
    "Supplier",
    "Supplies",
    "Phone",
    "Paystack",
    ...(money ? ["Spent (₦)", "Purchases", "Owed (₦)", "Last purchase"] : []),
  ];
}

export function supplierCsvLine(row: SupplierRow, money: boolean): CsvValue[] {
  return [
    row.name,
    row.supplies.map((x) => SUPPLY_LABELS[x]).join(", "),
    row.phone,
    row.bank?.payable ? "Can pay" : row.bank ? "Check account" : "No bank",
    ...(money ? [row.spentKobo / 100, row.purchases, row.owedKobo / 100, row.lastPurchase ?? ""] : []),
  ];
}
