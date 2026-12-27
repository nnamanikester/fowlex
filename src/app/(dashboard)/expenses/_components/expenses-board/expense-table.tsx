"use client";

import { Paperclip, Plus, Receipt } from "lucide-react";

import { PAYMENT_TONE } from "../expense-sheet";
import { EmptyState, FilterMenu, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { APPROVAL_LABELS, EXPENSE_SORTS, PAYMENT_STATUS_LABELS } from "@/lib/expenses/rules";
import { categoryName } from "@/lib/expenses/categories";
import type { ExpensePage, ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";

import { day, n } from "./helpers";
import { WaitingExpenses } from "./waiting-expenses";
import { type SpendProps } from "./use-spending";

const SHOW = [
  { value: "owed", label: "Owed" },
  { value: "paid", label: "Paid" },
  { value: "waiting", label: "Waiting for approval" },
  { value: "approved", label: "Approved" },
] as const;

/**
 * A page of the period's expenses. Its filters (`show`, `category`, `inBatch`, `farm`), search (`q`)
 * and page live in the address and are applied by the server; the total is all that match.
 */
export function ExpenseTable({
  list,
  props,
  onOpen,
  onSpend,
}: {
  list: ExpensePage;
  props: SpendProps;
  onOpen: (e: ExpenseView) => void;
  onSpend: () => void;
}) {
  const { categories } = props;
  const { params, go, pending } = useListParams();
  // Headers sort the whole list on the server; Export CSV is every expense that matches.
  const server = useListSort(EXPENSE_SORTS, "/api/expenses/csv");
  const status = (SHOW.find((s) => s.value === params.get("show"))?.value ?? "") as (typeof SHOW)[number]["value"] | "";
  const category = params.get("category") ?? "";
  // `inBatch`: the page's `batch` is Spend money's batch (`?spend=1&batch=`).
  const batch = params.get("inBatch") ?? "";
  // One farm's costs, or those the whole business shares ("shared").
  const farm = params.get("farm") ?? "";
  const filtered = !!(status || category || batch || farm || params.get("q"));
  const expenses = list.rows;
  const suppliers = new Map(props.suppliers.map((s) => [s.id, s.name]));
  const batches = new Map((props.allBatches ?? props.batches).map((b) => [b.id, b.code]));
  // With more than one farm, each cost says whose it is.
  const { farms } = useWorkspace();
  const farmName = (e: ExpenseView) =>
    e.farmId ? (farms.find((f) => f.id === e.farmId)?.name ?? "") : "Whole business";
  const payee = (e: ExpenseView) => (e.supplierId ? (suppliers.get(e.supplierId) ?? "") : e.payeeName);
  const columns: Column<ExpenseView>[] = [
    {
      id: "what",
      header: "Expense",
      cell: (e) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold text-fg">
            {e.description || categoryName(categories, e.category)}
          </span>
          <span className="block truncate text-xs font-normal text-fg-muted">
            {e.number}
            {e.lines.length > 0 && ` · ${n(e.lines.length)} item${e.lines.length === 1 ? "" : "s"} into stock`}
          </span>
        </span>
      ),
      sortValue: (e) => e.description || categoryName(categories, e.category),
      csv: (e) => e.description || categoryName(categories, e.category),
    },
    {
      id: "number",
      header: "Number",
      cell: (e) => <span className="whitespace-nowrap font-mono text-xs">{e.number}</span>,
      sortValue: (e) => e.number,
      csv: (e) => e.number,
      hideBelow: "lg",
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "date",
      header: "Date",
      cell: (e) => <span className="whitespace-nowrap">{day(e.date)}</span>,
      sortValue: (e) => e.date,
      csv: (e) => e.date,
    },
    {
      id: "category",
      header: "Category",
      cell: (e) => categoryName(categories, e.category),
      sortValue: (e) => categoryName(categories, e.category),
      csv: (e) => categoryName(categories, e.category),
      hideBelow: "md",
    },
    {
      id: "payee",
      header: "Paid to",
      cell: (e) => (
        <span className="line-clamp-2 max-w-[12rem]">{payee(e) || <span className="text-fg-subtle">–</span>}</span>
      ),
      sortValue: (e) => payee(e),
      csv: (e) => payee(e),
      hideBelow: "lg",
    },
    {
      id: "batch",
      header: "Batch",
      cell: (e) =>
        e.batchId ? (
          <span className="font-mono text-xs">{batches.get(e.batchId) ?? ""}</span>
        ) : (
          <span className="text-xs text-fg-muted">Shared</span>
        ),
      sortValue: (e) => (e.batchId ? (batches.get(e.batchId) ?? "") : ""),
      csv: (e) => (e.batchId ? (batches.get(e.batchId) ?? "") : "Shared"),
      hideBelow: "lg",
      defaultHidden: true,
      onPhone: false,
    },
    ...(farms.length > 1
      ? [
          {
            id: "farm",
            header: "Farm",
            cell: (e: ExpenseView) => <span className="text-xs">{farmName(e)}</span>,
            sortValue: farmName,
            csv: farmName,
            hideBelow: "lg" as const,
            onPhone: false,
          },
        ]
      : []),
    {
      id: "amount",
      header: "Amount",
      align: "right",
      className: "whitespace-nowrap",
      cell: (e) => formatNaira(e.amountKobo),
      sortValue: (e) => e.amountKobo,
      csv: (e) => e.amountKobo / 100,
      // Every expense that matches, not only this page's.
      total: () => formatNaira(list.amountKobo),
      totalCsv: (rows) => rows.reduce((s, e) => s + e.amountKobo, 0) / 100,
    },
    {
      id: "status",
      header: "Status",
      cell: (e) => (
        <span className="flex items-center gap-1.5">
          {e.approval === "approved" ? (
            <Badge tone={PAYMENT_TONE[e.paymentStatus]}>{PAYMENT_STATUS_LABELS[e.paymentStatus]}</Badge>
          ) : (
            <Badge tone={e.approval === "pending" ? "info" : "danger"}>{APPROVAL_LABELS[e.approval]}</Badge>
          )}
          {e.receipt && <Paperclip className="size-3.5 text-fg-subtle" aria-label="Has a receipt" />}
        </span>
      ),
      sortValue: (e) =>
        e.approval === "approved" ? PAYMENT_STATUS_LABELS[e.paymentStatus] : APPROVAL_LABELS[e.approval],
      csv: (e) => (e.approval === "approved" ? PAYMENT_STATUS_LABELS[e.paymentStatus] : APPROVAL_LABELS[e.approval]),
    },
    {
      id: "paidOn",
      header: "Paid on",
      cell: (e) =>
        e.paidOn ? (
          <span className="whitespace-nowrap">{day(e.paidOn)}</span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (e) => e.paidOn,
      csv: (e) => e.paidOn,
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "notes",
      header: "Notes",
      cell: (e) => <span className="line-clamp-2 text-xs text-fg-muted">{e.notes}</span>,
      csv: (e) => e.notes,
      defaultHidden: true,
      onPhone: false,
    },
  ];
  // The period's categories and batches, whatever page shows.
  const usedCategories = categories.filter((c) => list.used.categories.includes(c.key));
  return (
    <div className={cn("space-y-3", pending && "opacity-60 transition-opacity")} aria-busy={pending}>
      <WaitingExpenses />
      <DataTable
        label="Expenses"
        rows={expenses}
        columns={columns}
        getRowId={(e) => e.id}
        search={false}
        pageSize={list.size}
        csv={{ filename: `fowlex-expenses-${props.today}` }}
        server={server}
        onRowClick={onOpen}
        rowLabel={(e) => `Open ${e.number}, ${e.description || categoryName(categories, e.category)}`}
        filtered={filtered}
        filterCount={[status, category, batch, farm].filter(Boolean).length}
        toolbar={
          <>
            <ListSearch label="Search expenses" placeholder="Search by what, who or number" />
            <FilterMenu
              label="Show"
              value={status}
              onChange={(v) => go({ show: v || undefined })}
              options={SHOW}
              anyLabel="All"
            />
            <FilterMenu
              label="Category"
              value={category}
              onChange={(v) => go({ category: v || undefined })}
              options={usedCategories.map((c) => ({ value: c.key, label: c.name }))}
            />
            <FilterMenu
              label="Batch"
              value={batch}
              onChange={(v) => go({ inBatch: v || undefined })}
              options={[
                { value: "shared", label: "Shared (no batch)" },
                ...list.used.batches.map((b) => ({ value: b, label: batches.get(b) ?? b })),
              ]}
            />
            {farms.length > 1 && (
              <FilterMenu
                label="Farm"
                value={farm}
                onChange={(v) => go({ farm: v || undefined })}
                anyLabel="All farms"
                options={[
                  ...farms.map((f) => ({ value: f.id, label: f.name })),
                  { value: "shared", label: "Whole business" },
                ]}
              />
            )}
          </>
        }
        empty={
          <Panel>
            <EmptyState
              icon={<Receipt />}
              title="No expenses in this period"
              description="Choose a longer period, or record what was spent."
              action={
                props.canWrite ? (
                  <Button size="sm" onClick={onSpend}>
                    <Plus /> Spend money
                  </Button>
                ) : undefined
              }
            />
          </Panel>
        }
      />
      <ListPager page={list.page} size={list.size} total={list.total} />
    </div>
  );
}
