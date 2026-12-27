"use client";

import { type Column } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import type { DeskRow } from "@/lib/billing/desk";
import { counted } from "@/lib/words";

import { STATUS, day, naira } from "./helpers";

/** The desk's columns; the month's total is every subscription shown (`mrrKobo`, from the server). */
export function deskColumns(mrrKobo: number | undefined): Column<DeskRow>[] {
  return [
    {
      id: "business",
      header: "Business",
      cell: (r) => <span className="font-semibold text-fg">{r.business || "A business"}</span>,
      sortValue: (r) => r.business,
      csv: (r) => r.business,
    },
    {
      id: "plan",
      header: "Plan",
      cell: (r) => (
        <span>
          {r.plan.name} <span className="font-mono text-xs text-fg-subtle">v{r.plan.version}</span>
          {r.pending && <span className="block text-xs text-fg-muted">→ {r.pending} at renewal</span>}
        </span>
      ),
      csv: (r) => `${r.plan.name} v${r.plan.version}`,
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
          {r.paused && <Badge>Paused</Badge>}
          {r.cancelAtPeriodEnd && r.status !== "cancelled" && <Badge tone="warning">Cancelling</Badge>}
        </span>
      ),
      sortValue: (r) => r.status,
      csv: (r) => [r.status, r.paused && "paused", r.cancelAtPeriodEnd && "cancelling"].filter(Boolean).join(" "),
    },
    {
      id: "terms",
      header: "Interval and farms",
      cell: (r) => `${r.interval === "yearly" ? "Yearly" : "Monthly"} · ${counted(r.farms, "farm")}`,
      csv: (r) => `${r.interval}, ${r.farms}`,
      hideBelow: "lg",
    },
    {
      id: "mrr",
      header: "A month",
      cell: (r) => (
        <span className="num">
          {naira(r.monthlyKobo)}
          {r.deal && (
            <span className="block text-xs text-fg-muted">
              deal {r.deal.kind === "percent" ? `${r.deal.value}% off` : naira(r.deal.value)}
            </span>
          )}
        </span>
      ),
      csv: (r) => r.monthlyKobo / 100,
      align: "right",
      // Every subscription shown, from the server, not only this page.
      total: () => naira(mrrKobo ?? 0),
      totalCsv: () => (mrrKobo ?? 0) / 100,
    },
    {
      id: "pays",
      header: "Each period",
      cell: (r) => <span className="num">{naira(r.totalKobo)}</span>,
      csv: (r) => r.totalKobo / 100,
      align: "right",
      hideBelow: "lg",
      defaultHidden: true,
    },
    {
      id: "next",
      header: "Next charge",
      cell: (r) =>
        r.status === "trialing" && r.trialEndsAt ? <span>Trial ends {day(r.trialEndsAt)}</span> : day(r.nextChargeAt),
      sortValue: (r) => r.nextChargeAt ?? "",
      csv: (r) => r.nextChargeAt ?? "",
      hideBelow: "md",
    },
    {
      id: "card",
      header: "Card",
      cell: (r) => (r.hasCard ? "On file" : <span className="text-fg-muted">None</span>),
      csv: (r) => (r.hasCard ? "yes" : "no"),
      hideBelow: "lg",
    },
  ];
}
