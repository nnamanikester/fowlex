"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Clock, Paperclip, Plus, Receipt, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";

import { ExpenseSheet, PAYMENT_TONE } from "./expense-sheet";
import { BudgetsPanel } from "./budget-bars";
import { NO_REPEATS, RepeatsPanel } from "./repeats-panel";
import { SpendFlow } from "./spend-flow";
import { EquipmentFlow } from "../../inventory/equipment/_components/equipment-flow";
import { type SpendDefaults, SpendSheet } from "./spend-sheet";
import { PeriodPicker, type View } from "@/components/analytics";
import { BarList, StackChart } from "@/components/charts";
import { EmptyState, Fab, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatRange } from "@/lib/dates";
import { APPROVAL_LABELS, EXPENSE_SORTS, PAYMENT_STATUS_LABELS } from "@/lib/expenses/rules";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import { budgetRows } from "@/lib/expenses/budget";
import type { ExpensePage, ExpenseView } from "@/lib/expenses/service";
import type { RecurringPage } from "@/lib/recurring/service";
import type { ItemView } from "@/lib/inventory/items";
import { formatNaira } from "@/lib/money";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { refreshWhenOnline } from "@/lib/offline/outbox";
import { expenseInsights } from "@/lib/expenses/insights";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { Figure } from "../../reports/_components/reports-board";
import type { SupplierView } from "@/lib/suppliers/service";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;

/** Shared by the Expenses, Inventory and supplier pages: spending and paying, with the same sheets. */
export type SpendProps = {
  /** The farm's expense categories, with their names. */
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  allBatches?: { id: string; code: string }[];
  /** The farm has incubators: spending can be charged to the hatchery. */
  hatchery?: boolean;
  today: string;
  canWrite: boolean;
  canPay: boolean;
  /** Owners: approve what managers spend above the approval limit. */
  canApprove?: boolean;
};

/** Opens the spend sheet, then the pay step when Paystack was chosen; and any expense's sheet. */
export function useSpending(
  props: SpendProps,
  initial: { spend?: SpendDefaults | null; open?: ExpenseView | null; pay?: boolean } = {},
  /** Opened from elsewhere (the flow host): a saved expense goes back to it, unless it's paid next. */
  onRecorded?: (expense: ExpenseView, message: string) => void,
) {
  const router = useRouter();
  const [spending, setSpending] = React.useState<SpendDefaults | null>(initial.spend ?? null);
  // Spending is a guided flow (spend-flow.tsx), equipment its own (equipment-flow.tsx); anything the
  // flow hands over, the full form.
  const [full, setFull] = React.useState(false);
  const spend = (defaults: SpendDefaults | null) => {
    setFull(false);
    setSpending(defaults);
  };
  const saved = (expense: ExpenseView, { pay }: { pay: boolean }) => {
    setSpending(null);
    if (onRecorded && !pay) return onRecorded(expense, `${expense.number} recorded.`);
    toast.success(`${expense.number} recorded.`);
    router.refresh();
    if (pay) setOpen({ expense, pay: true });
  };
  const [open, setOpen] = React.useState<{ expense: ExpenseView; pay: boolean } | null>(
    initial.open ? { expense: initial.open, pay: initial.pay ?? false } : null,
  );
  const sheets = (
    <>
      {spending &&
        (spending.category === "equipment" && !full ? (
          <EquipmentFlow
            suppliers={props.suppliers}
            today={props.today}
            onClose={() => setSpending(null)}
            onSaved={() => refreshWhenOnline(router)}
          />
        ) : full ? (
          <SpendSheet {...props} defaults={spending} onClose={() => setSpending(null)} onSaved={saved} />
        ) : (
          <SpendFlow
            {...props}
            defaults={spending}
            onClose={() => setSpending(null)}
            onSaved={saved}
            onFull={(defaults) => {
              setSpending(defaults);
              // Equipment has its own flow; the rest goes to the full form.
              setFull(defaults.category !== "equipment");
            }}
          />
        ))}
      {open && (
        <ExpenseSheet
          key={open.expense.id}
          expense={open.expense}
          categories={props.categories}
          suppliers={props.suppliers}
          items={props.items}
          batches={props.allBatches ?? props.batches}
          canWrite={props.canWrite}
          canPay={props.canPay}
          canApprove={props.canApprove ?? false}
          startPay={open.pay}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
  return {
    spend,
    show: (expense: ExpenseView) => setOpen({ expense, pay: false }),
    sheets,
    /** Something is open: spending, or an expense (its pay step). */
    active: !!spending || !!open,
  };
}

/**
 * Expenses: first what the farm spends (against the period before, what's owed and waiting, this
 * month at its pace, by category month by month, against budgets, batch and shared costs, and the
 * biggest), then the period's expenses a page at a time in a table to search, filter, sort and export.
 */
export function ExpensesBoard({
  list,
  counted,
  waiting,
  recurring = NO_REPEATS,
  open,
  payNow = false,
  spendForBatch,
  period,
  view,
  ...props
}: SpendProps & {
  /** A page of the period's expenses, as the address's filters ask. */
  list: ExpensePage;
  /** What the analytics count (`expensesForInsights`): empty when the list is shown. */
  counted: ExpenseView[];
  /** Waiting for an owner's approval, whatever their day. */
  waiting: ExpenseView[];
  recurring?: RecurringPage;
  /** Opens this expense (a link from a batch or elsewhere). */
  open?: ExpenseView | null;
  /** And goes straight to paying it (after booking chicks to pay through Paystack). */
  payNow?: boolean;
  /** Opens Spend money charged to this batch. */
  spendForBatch?: string;
  period: PeriodRange;
  view: View;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const { categories } = props;
  const { spend, show, sheets } = useSpending(props, {
    open: open ?? null,
    pay: payNow,
    spend: spendForBatch ? { kind: "other", batchId: spendForBatch } : null,
  });
  const insights = expenseInsights(counted, categories, period, props.today);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
        <div className="flex items-center gap-3">
          {props.canWrite && (
            <Button size="sm" className="hidden lg:inline-flex" onClick={() => spend({})}>
              <Plus /> Spend money
            </Button>
          )}
        </div>
      </div>

      {props.canApprove && waiting.length > 0 && (
        <ApprovalQueue expenses={waiting} categories={categories} onReview={show} />
      )}

      {view === "analytics" ? (
        <Analytics
          insights={insights}
          expenses={counted}
          categories={categories}
          recurring={recurring}
          today={props.today}
          canWrite={props.canWrite}
          onOpen={show}
          onSpend={() => spend({})}
        />
      ) : (
        <ExpenseTable list={list} props={props} onOpen={show} onSpend={() => spend({})} />
      )}
      {props.canWrite && <Fab label="Spend money" icon={<Plus />} onClick={() => spend({})} />}
      {sheets}
    </div>
  );
}

function Analytics({
  insights: i,
  expenses,
  categories,
  recurring,
  today,
  canWrite,
  onOpen,
  onSpend,
}: {
  insights: ReturnType<typeof expenseInsights<ExpenseView>>;
  expenses: ExpenseView[];
  categories: CategoryView[];
  recurring: RecurringPage;
  today: string;
  canWrite: boolean;
  onOpen: (e: ExpenseView) => void;
  onSpend: () => void;
}) {
  if (!expenses.length)
    return (
      <>
        <Panel>
          <EmptyState
            icon={<Receipt />}
            title="No expenses yet"
            description="Record stock you buy and every other cost, paid or owed. Receipts are optional."
            action={
              canWrite ? (
                <Button size="sm" onClick={onSpend}>
                  <Plus /> Spend money
                </Button>
              ) : undefined
            }
          />
        </Panel>
        <RepeatsPanel recurring={recurring} categories={categories} canWrite={canWrite} />
      </>
    );
  const vs = "vs the period before";
  const budgets = budgetRows(categories, expenses, today.slice(0, 7));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Spent"
          icon={<Receipt />}
          value={<Figure kobo={i.spentKobo} />}
          valueText={formatNaira(i.spentKobo)}
          delta={delta(i.spentKobo, i.previousKobo)}
          invert
          comparedTo={vs}
          hint={`${n(i.count)} expense${i.count === 1 ? "" : "s"}, approved`}
          spark={i.months.map((m) => i.series.reduce((s, x) => s + (m[x.key] ?? 0), 0))}
          href="/expenses?view=list"
          action="Open the expense list"
        />
        <MetricCard
          label="Owed"
          icon={<Wallet />}
          value={<Figure kobo={i.owedKobo} />}
          valueText={formatNaira(i.owedKobo)}
          hint={`${n(i.owedCount)} not paid yet${i.sendingKobo ? `, ${formatNaira(i.sendingKobo)} on its way` : ""}`}
          href="/expenses?view=list"
          action="Open the expense list"
        />
        <MetricCard
          label="At this pace"
          icon={<TrendingUp />}
          value={<Figure kobo={i.monthProjectedKobo} />}
          valueText={formatNaira(i.monthProjectedKobo)}
          delta={delta(i.monthProjectedKobo, i.lastMonthKobo)}
          invert
          comparedTo="vs last month"
          hint={`${formatNaira(i.monthSoFarKobo)} so far`}
          href="/expenses?view=list&period=month"
          action="Open this month's expenses"
        />
        <MetricCard
          label="Awaiting approval"
          icon={<Clock />}
          value={<Figure kobo={i.waitingKobo} />}
          valueText={formatNaira(i.waitingKobo)}
          hint={i.waitingCount ? `${n(i.waitingCount)} not in the totals until approved` : "Nothing waiting"}
          href="/expenses?view=list"
          action="Open the expense list"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Spend by category" description="Approved spending each month, by what it was for.">
          {i.series.length ? (
            <StackChart
              title="Spend by category, by month"
              data={i.months.map((m) => ({ ...m, label: short(m.month) }))}
              series={i.series}
            />
          ) : (
            <EmptyState title="Nothing spent" description="Nothing approved in this period." />
          )}
        </Panel>
        <Panel title="Categories" description="What the period's money went on, biggest first.">
          <BarList
            title="Spending by category"
            otherLabel="Everything else"
            items={i.categories.map((c) => ({ label: c.name, value: c.kobo }))}
          />
        </Panel>
      </div>

      <div className={budgets.length ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
        <BudgetsPanel rows={budgets} />
        <Panel
          title="Batch and shared costs"
          description={`${formatNaira(i.batchKobo)} charged to batches, ${formatNaira(i.sharedKobo)} shared across the farm.`}
        >
          <StackChart
            title="Batch and shared costs, by month"
            data={i.split.map((m) => ({ label: short(m.month), batch: m.batchKobo, shared: m.sharedKobo }))}
            series={[
              { key: "batch", label: "Charged to a batch" },
              { key: "shared", label: "Shared" },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Largest expenses" description="The period's biggest, approved." flush>
        {i.largest.length ? (
          <ul className="divide-y divide-line">
            {i.largest.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => onOpen(e)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-fg">
                      {e.description || categoryName(categories, e.category)}
                    </span>
                    <span className="block truncate text-xs text-fg-muted">
                      {e.number} · {day(e.date)} · {categoryName(categories, e.category)}
                    </span>
                  </span>
                  <span className="num font-semibold text-fg">{formatNaira(e.amountKobo)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing spent" description="Nothing approved in this period." />
        )}
      </Panel>
      <RepeatsPanel recurring={recurring} categories={categories} canWrite={canWrite} />
    </div>
  );
}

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

/** Owners: what managers spent above the approval limit, approved in a tap or opened to reject. */
function ApprovalQueue({
  expenses,
  categories,
  onReview,
}: {
  expenses: ExpenseView[];
  categories: CategoryView[];
  onReview: (e: ExpenseView) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const approve = async (e: ExpenseView) => {
    setBusy(e.id);
    try {
      await apiRequest(`/api/expenses/${e.id}/approve`, "POST");
      toast.success(`${e.number} approved.`);
      router.refresh();
    } catch (error) {
      toast.error((error as AuthError).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      title={`Waiting for your approval (${expenses.length})`}
      description="Above your approval limit: they don't count until you approve them."
      flush
    >
      <ul className="divide-y divide-line">
        {expenses.map((e) => (
          <li key={e.id} className="flex items-center gap-3 px-5 py-3">
            <button
              type="button"
              onClick={() => onReview(e)}
              className="focus-ring min-w-0 flex-1 rounded-md text-left"
            >
              <span className="block truncate font-semibold text-fg">
                {e.description || categoryName(categories, e.category)}
              </span>
              <span className="num block text-xs text-fg-muted">
                {e.number} · {formatNaira(e.amountKobo)}
              </span>
            </button>
            <Button
              size="sm"
              loading={busy === e.id}
              onClick={() => void approve(e)}
              aria-label={`Approve ${e.number}`}
            >
              Approve
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
