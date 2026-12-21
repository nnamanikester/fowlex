"use client";

import { FileDown } from "lucide-react";

import { DateRangePicker, FilterMenu, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import type { DateRange } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { WALLET_SORTS } from "@/lib/wallets/sorts";
import type { WalletLine } from "@/lib/wallets/statement";

const TYPES = [
  { value: "payment", label: "Payments in" },
  { value: "deposit", label: "Top-ups" },
  { value: "payout", label: "Payments out" },
  { value: "withdrawal", label: "Withdrawals" },
  { value: "subscription", label: "Fowlex subscription" },
  { value: "reversal", label: "Reversals" },
  { value: "adjustment", label: "Corrections" },
] as const;
type TypeKey = (typeof TYPES)[number]["value"];
const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t.value, t.label])) as Record<string, string>;

const STATUS: Record<string, { label: string; tone: "info" | "danger" | "neutral" } | undefined> = {
  processing: { label: "Held", tone: "info" },
  failed: { label: "Didn't go", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  reversed: { label: "Reversed", tone: "neutral" },
};

const day = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * A page of the wallet's movements in the days chosen, as the app's data table: when, what, the
 * money and its charges, and the balance after it. The days, kind, direction, search and page are
 * kept in the address and read by the server a page at a time; download the statement for the
 * same days as a PDF or CSV.
 */
export function WalletTransactions({
  currency,
  lines,
  range,
  kind,
  direction,
}: {
  currency: string;
  /** The page of movements the address asks for, with the total that match. */
  lines: Paged<WalletLine>;
  range: DateRange;
  kind: string;
  direction: string;
}) {
  const { go, pending } = useListParams();
  const server = useListSort(WALLET_SORTS, "/api/wallet/transactions/csv");
  const type = TYPES.some((t) => t.value === kind) ? (kind as TypeKey) : "";
  const way = direction === "credit" || direction === "debit" ? direction : "";
  const money = (minor: number) => formatMoney(minor, currency);
  const columns: Column<WalletLine>[] = [
    {
      id: "what",
      header: "What",
      cell: (l) => (
        <div className="min-w-0 space-y-1">
          <p className="truncate text-fg">{l.purpose || TYPE_LABEL[l.category] || l.category}</p>
          <p className="text-xs text-fg-muted">
            {TYPE_LABEL[l.category] ?? l.category}
            {STATUS[l.status] && (
              <Badge tone={STATUS[l.status]!.tone} className="ml-2">
                {STATUS[l.status]!.label}
              </Badge>
            )}
          </p>
        </div>
      ),
      sortValue: (l) => l.purpose,
      csv: (l) => l.purpose || TYPE_LABEL[l.category] || l.category,
    },
    { id: "when", header: "When", cell: (l) => day(l.at), sortValue: (l) => l.at, csv: (l) => l.at },
    {
      id: "amount",
      header: "Amount",
      align: "right",
      cell: (l) => money(l.amount),
      sortValue: (l) => l.amount,
      csv: (l) => l.amount / 100,
      hideBelow: "md",
    },
    {
      id: "charges",
      header: "Charges",
      align: "right",
      cell: (l) => (l.charge ? money(l.charge) : "–"),
      sortValue: (l) => l.charge,
      csv: (l) => l.charge / 100,
      hideBelow: "md",
    },
    {
      id: "net",
      header: "In or out",
      align: "right",
      cell: (l) =>
        l.net === 0 ? (
          <span className="text-fg-muted">–</span>
        ) : (
          <span className={l.net > 0 ? "text-success-fg" : "text-fg"}>
            {l.net > 0 ? "+" : "−"}
            {money(Math.abs(l.net))}
          </span>
        ),
      sortValue: (l) => l.net,
      csv: (l) => l.net / 100,
    },
    {
      id: "balance",
      header: "Balance after",
      align: "right",
      cell: (l) => (l.balanceAfter === null ? "–" : money(l.balanceAfter)),
      sortValue: (l) => l.balanceAfter,
      csv: (l) => (l.balanceAfter === null ? null : l.balanceAfter / 100),
      hideBelow: "sm",
    },
    {
      id: "reference",
      header: "Reference",
      cell: (l) => <span className="num text-xs">{l.reference}</span>,
      csv: (l) => l.reference,
      defaultHidden: true,
      onPhone: false,
    },
  ];
  const statement = (format: "pdf" | "csv") =>
    `/api/wallet/statement?from=${range.from}&to=${range.to}${format === "csv" ? "&format=csv" : ""}`;

  return (
    <Panel
      label="Transactions"
      title="Transactions"
      description="Every movement, with its charges and the balance after it."
      actions={
        <div className="flex flex-wrap gap-2">
          <LinkButton href={statement("pdf")} size="sm" variant="secondary" prefetch={false}>
            <FileDown /> Statement PDF
          </LinkButton>
          <LinkButton href={statement("csv")} size="sm" variant="ghost" prefetch={false}>
            CSV
          </LinkButton>
        </div>
      }
    >
      <div className={cn("space-y-3 px-5 py-4", pending && "opacity-60 transition-opacity")} aria-busy={pending}>
        <DataTable
          label="Wallet transactions"
          rows={lines.rows}
          columns={columns}
          getRowId={(l) => l.id}
          search={false}
          filtered
          pageSize={lines.size}
          csv={{ filename: "fowlex-wallet" }}
          server={server}
          empty={<p className="py-6 text-center text-sm text-fg-muted">Nothing moved in these days.</p>}
          toolbar={
            <>
              <ListSearch label="Search wallet transactions" placeholder="Search by what or reference" />
              <DateRangePicker value={range} onChange={(r) => go({ from: r.from, to: r.to })} label="Days" />
              <FilterMenu label="Kind" value={type} options={TYPES} onChange={(v) => go({ kind: v || undefined })} />
              <FilterMenu
                label="In or out"
                value={way}
                options={[
                  { value: "credit", label: "Money in" },
                  { value: "debit", label: "Money out" },
                ]}
                onChange={(v) => go({ direction: v || undefined })}
              />
            </>
          }
        />
        <ListPager page={lines.page} size={lines.size} total={lines.total} />
      </div>
    </Panel>
  );
}
