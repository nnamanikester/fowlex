"use client";

import type { DeskRow } from "@/lib/billing/desk";
import { downloadCsv, toCsv } from "@/lib/csv";

/** The ticked rows as a CSV, as the table's own export writes them. */
export function exportRows(rows: DeskRow[]) {
  downloadCsv(
    "fowlex-subscriptions-ticked.csv",
    toCsv(
      [
        "Business",
        "Plan",
        "Version",
        "Status",
        "Interval",
        "Farms",
        "A month (₦)",
        "Each period (₦)",
        "Next charge",
        "Card",
      ],
      rows.map((r) => [
        r.business,
        r.plan.name,
        r.plan.version,
        r.status,
        r.interval,
        r.farms,
        r.monthlyKobo / 100,
        r.totalKobo / 100,
        r.nextChargeAt ?? "",
        r.hasCard ? "yes" : "no",
      ]),
    ),
  );
}
