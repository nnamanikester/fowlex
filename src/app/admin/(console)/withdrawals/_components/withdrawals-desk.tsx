"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowUpFromLine, CheckCheck, ChevronLeft, ChevronRight, ShieldAlert, Snowflake } from "lucide-react";

import { FreezesTab, LimitsTab } from "./withdrawal-controls";
import { WithdrawalPanel } from "./withdrawal-panel";
import { ago, money, RISK, STATUS } from "./words";
import { FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { PageTabs } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { PageHeader } from "@/components/kit/page-header";
import { StatCardSkeleton, TableSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeskWithdrawal } from "@/lib/wallets/withdrawal-desk";
import type { WithdrawalQueue } from "@/lib/wallets/withdrawals";
import { counted } from "@/lib/words";
import { cn } from "@/lib/utils";

type Desk = {
  rows: DeskWithdrawal[];
  page: number;
  size: number;
  total: number;
  /** The totals row, over every withdrawal in the view and search. */
  sums: { amountKobo: number };
  counts: Record<string, number>;
  strip: {
    decisions: number;
    waitingKobo: number;
    oldestHours: number | null;
    withOwner: number;
    withOwnerKobo: number;
    processingKobo: number;
    failedThisWeek: number;
    risk: { high: number; medium: number; low: number };
  };
};

const VIEWS: { id: string; label: string }[] = [
  { id: "review", label: "Awaiting review" },
  { id: "approval", label: "Awaiting second owner" },
  { id: "processing", label: "Processing" },
  { id: "paid", label: "Paid" },
  { id: "failed", label: "Failed" },
  { id: "reversed", label: "Reversed" },
  { id: "closed", label: "Rejected or expired" },
  { id: "all", label: "All" },
];
const TABS = [
  { id: "queue", label: "Queue" },
  { id: "freezes", label: "Freezes" },
  { id: "limits", label: "Limits" },
];
const SIZE = 50;
const FROZEN_SIZE = 25;

/**
 * The Withdrawals desk (the withdrawals redo). It leads with what needs a decision now, how much
 * money waits and how risky it is; then the queue in views, each row saying in plain words why it
 * was flagged; each one opens beside the list with its story and Paystack's word on it. Low-risk
 * ones are approved together; failed transfers are sent again, once. Freezes and Limits have tabs.
 */
export function WithdrawalsDesk({ canReview, canFreeze }: { canReview: boolean; canFreeze: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get("tab")) ? (params.get("tab") as string) : "queue";
  const view = VIEWS.some((v) => v.id === params.get("view")) ? (params.get("view") as string) : "review";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const open = params.get("open");
  const frozenPage = Math.max(1, Number(params.get("frozenPage")) || 1);
  const key = `view=${view}&page=${page}&size=${SIZE}`;
  // The queue's frozen businesses a page at a time; its review and latest lists are the desk's here.
  const queueKey = `frozenPage=${frozenPage}&frozenSize=${FROZEN_SIZE}&reviewSize=1&recentSize=1`;
  const [loaded, setLoaded] = React.useState<{ key: string; data: Desk } | null>(null);
  const [queue, setQueue] = React.useState<WithdrawalQueue | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [bulk, setBulk] = React.useState<{ rows: DeskWithdrawal[]; clear: () => void } | null>(null);

  React.useEffect(() => {
    let live = true;
    // The desk on every tab: Freezes says what freezing would hold, in figures.
    const desk = authRequest<Desk>(`/api/withdrawals/desk?${key}`, "GET").then(
      (data) => live && setLoaded({ key, data }),
    );
    Promise.all([
      desk,
      authRequest<WithdrawalQueue>(`/api/withdrawals?${queueKey}`, "GET").then((q) => live && setQueue(q)),
    ])
      .then(() => live && setFailure(null))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key, queueKey, turn]);

  const go = (next: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const base: Record<string, string | undefined> = {
      ...(tab !== "queue" && { tab }),
      ...(view !== "review" && { view }),
      ...(page > 1 && { page: String(page) }),
      ...(frozenPage > 1 && { frozenPage: String(frozenPage) }),
      ...(open && { open }),
    };
    for (const [k, v] of Object.entries({ ...base, ...next })) if (v) q.set(k, v);
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  const refresh = () => setTurn((t) => t + 1);
  const data = loaded?.data;
  const stale = !!loaded && loaded.key !== key;

  const sums = data?.sums ?? { amountKobo: 0 };
  const columns: Column<DeskWithdrawal>[] = [
    {
      id: "business",
      header: "Business",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="flex items-center gap-1.5 font-semibold text-fg">
            {r.businessName || "A business"}
            {r.frozen && (
              <Snowflake className="size-3.5 text-info-fg" aria-label="Withdrawals frozen for this business" />
            )}
          </span>
          <span className="block text-xs text-fg-muted">by {r.requestedBy.name}</span>
        </span>
      ),
      sortValue: (r) => r.businessName,
      csv: (r) => r.businessName,
    },
    {
      id: "amount",
      header: "Amount",
      cell: (r) => <span className="num font-semibold text-fg">{money(r.amountKobo, r.currency)}</span>,
      sortValue: (r) => r.amountKobo,
      csv: (r) => r.amountKobo / 100,
      align: "right",
      total: () => money(sums.amountKobo),
    },
    {
      id: "why",
      header: view === "review" ? "Why it's flagged" : "Risk",
      cell: (r) => <RiskCell row={r} />,
      sortValue: (r) => ({ high: 3, medium: 2, low: 1 })[r.risk.level],
      csv: (r) => [RISK[r.risk.level].label, ...r.risk.signals.map((s) => s.label)].join("; "),
    },
    {
      id: "bank",
      header: "To",
      cell: (r) => (
        <span className="text-sm">
          {r.bank.bankName} <span className="num text-fg-muted">{r.bank.accountNumber}</span>
        </span>
      ),
      csv: (r) => `${r.bank.bankName} ${r.bank.accountNumber}`,
      hideBelow: "lg",
    },
    {
      id: "asked",
      header: view === "review" ? "Waiting" : "Asked",
      cell: (r) => <span className="whitespace-nowrap text-fg-muted">{ago(r.createdAt)}</span>,
      sortValue: (r) => r.createdAt,
      csv: (r) => r.createdAt,
      hideBelow: "md",
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
          {r.retriedAs && <Badge>Sent again</Badge>}
          {r.retryOf && <Badge tone="info">A retry</Badge>}
        </span>
      ),
      sortValue: (r) => r.status,
      csv: (r) => r.status,
      hideBelow: view === "review" ? "lg" : undefined,
      onPhone: view !== "review",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Withdrawals"
        description="Businesses moving money from their Fowlex wallet to their own bank account. Fowlex looks first when something is unusual."
      />
      <PageTabs tabs={TABS} tab={tab} path="/withdrawals" />
      {failure && <FormAlert title={failure.message} />}

      {queue?.frozenAll && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-info/30 bg-info-subtle px-4 py-3 text-sm text-info-fg"
        >
          <Snowflake className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">Every withdrawal is frozen.</span> Nothing new can be asked for or sent;
            what&rsquo;s held stays held. {queue.frozenAll.reason} ({queue.frozenAll.byName}).
          </p>
        </div>
      )}

      {tab === "freezes" ? (
        queue ? (
          <FreezesTab
            queue={queue}
            canFreeze={canFreeze}
            money={data?.strip ?? null}
            onChanged={refresh}
            onPage={(p) => go({ frozenPage: p > 1 ? String(p) : undefined })}
          />
        ) : (
          !failure && <TableSkeleton rows={4} columns={3} />
        )
      ) : tab === "limits" ? (
        queue ? (
          <LimitsTab queue={queue} canEdit={canFreeze} onSaved={refresh} />
        ) : (
          !failure && <TableSkeleton rows={4} columns={3} />
        )
      ) : (
        <>
          {data ? (
            <Decision
              strip={data.strip}
              canReview={canReview}
              onShow={() => go({ view: undefined, page: undefined })}
            />
          ) : (
            <div className="h-36 animate-pulse rounded-2xl border border-line bg-surface" aria-hidden />
          )}
          <section aria-label="Money in motion" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {data ? (
              <>
                <StatCard
                  label="With a second owner"
                  value={money(data.strip.withOwnerKobo)}
                  hint={`${counted(data.strip.withOwner, "withdrawal")} for another owner to approve`}
                />
                <StatCard
                  label="On the way to banks"
                  value={money(data.strip.processingKobo)}
                  hint="Sent to Paystack, not yet confirmed"
                />
                <StatCard
                  label="Failed or returned this week"
                  value={data.strip.failedThisWeek.toLocaleString("en-NG")}
                  hint="Not sent again yet; the money is back in each wallet"
                  className="col-span-2 lg:col-span-1"
                />
              </>
            ) : (
              [0, 1, 2].map((i) => <StatCardSkeleton key={i} spark={false} />)
            )}
          </section>

          <SavedViews
            storageKey="withdrawals"
            current={view === "review" ? {} : { view }}
            onApply={(f) => go({ view: f.view, page: undefined })}
            views={VIEWS.map((v) => ({
              id: v.id,
              label: v.label,
              filters: (v.id === "review" ? {} : { view: v.id }) as Record<string, string>,
              count: data?.counts[v.id],
            }))}
          />

          {!data && !failure ? (
            <TableSkeleton rows={8} columns={5} />
          ) : (
            data && (
              <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
                <DataTable
                  label="Withdrawals"
                  rows={data.rows}
                  columns={columns}
                  getRowId={(r) => r.id}
                  searchPlaceholder="Search this page"
                  rowLabel={(r) => `Open ${money(r.amountKobo)} from ${r.businessName}`}
                  onRowClick={(r) => go({ open: r.id })}
                  keyboard
                  pageSize={SIZE}
                  csv={{ filename: `fowlex-withdrawals-${view}` }}
                  selectable={
                    canReview && view === "review"
                      ? {
                          label: (r) => `${r.businessName} ${money(r.amountKobo)}`,
                          actions: (rows, clear) => <BulkButton rows={rows} onOpen={() => setBulk({ rows, clear })} />,
                        }
                      : undefined
                  }
                  empty={
                    <EmptyState
                      icon={view === "review" ? <CheckCheck /> : <ArrowUpFromLine />}
                      title={view === "review" ? "Nothing needs a decision" : "None here"}
                      description={
                        view === "review"
                          ? "Every withdrawal Fowlex flagged has been decided. New ones show here, oldest first."
                          : "Withdrawals in this view show here as they happen."
                      }
                    />
                  }
                />
                <Pager
                  page={data.page}
                  size={data.size}
                  total={data.total}
                  onPage={(p) => go({ page: p > 1 ? String(p) : undefined })}
                />
              </div>
            )
          )}
        </>
      )}

      <WithdrawalPanel id={open} onClose={() => go({ open: undefined })} canReview={canReview} onChanged={refresh} />
      {bulk && (
        <BulkApprove
          rows={bulk.rows}
          onClose={() => setBulk(null)}
          onDone={() => {
            bulk.clear();
            setBulk(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** The opening statement: what needs a decision, how much money, how old, how risky. */
function Decision({ strip, canReview, onShow }: { strip: Desk["strip"]; canReview: boolean; onShow: () => void }) {
  const { decisions, risk } = strip;
  if (!decisions)
    return (
      <section
        aria-label="Needs a decision"
        className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-card"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-success-subtle text-success-fg">
          <CheckCheck className="size-5" aria-hidden />
        </span>
        <div>
          <p className="font-semibold text-fg-heading">Nothing needs a decision</p>
          <p className="text-sm text-fg-muted">
            Withdrawals Fowlex flags wait here until someone approves or rejects them.
          </p>
        </div>
      </section>
    );
  const parts: { n: number; level: "high" | "medium" | "low"; words: string }[] = [
    { n: risk.high, level: "high", words: "high risk" },
    { n: risk.medium, level: "medium", words: "to check" },
    { n: risk.low, level: "low", words: "low risk" },
  ];
  return (
    <section
      aria-label="Needs a decision"
      className="overflow-hidden rounded-2xl border border-warning/30 bg-surface shadow-card"
    >
      <div className="flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between md:p-6">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-warning-subtle text-warning-fg">
            <ShieldAlert className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-fg-muted">Needs a decision now</p>
            <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-fg-heading md:text-3xl">
              {counted(decisions, "withdrawal")} <span className="text-fg-muted">·</span>{" "}
              <span className="num">{money(strip.waitingKobo)}</span> waiting
            </p>
            <p className="mt-1 text-sm text-fg-muted">
              {strip.oldestHours !== null &&
                `The oldest has waited ${strip.oldestHours < 1 ? "under an hour" : counted(strip.oldestHours, "hour")}. `}
              The money is held in each wallet until you decide.
            </p>
          </div>
        </div>
        <Button variant="secondary" onClick={onShow} className="shrink-0">
          {canReview ? "Review them" : "See them"}
        </Button>
      </div>
      <ul aria-label="By risk" className="grid grid-cols-3 divide-x divide-line border-t border-line bg-surface-subtle">
        {parts.map((p) => (
          <li key={p.level} className="px-4 py-3 md:px-6">
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-full",
                  p.level === "high" ? "bg-danger" : p.level === "medium" ? "bg-warning" : "bg-success",
                )}
              />
              {p.words[0].toUpperCase() + p.words.slice(1)}
            </p>
            <p className="num mt-0.5 text-xl font-bold text-fg-heading">{p.n}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RiskCell({ row }: { row: DeskWithdrawal }) {
  const r = RISK[row.risk.level];
  const [first, ...rest] = row.risk.signals;
  return (
    <span className="block min-w-0 space-y-1">
      <Badge tone={r.tone}>{r.label}</Badge>
      {first && (
        <span className="block text-xs text-fg-muted">
          {first.label}
          {rest.length > 0 && <span className="text-fg-subtle"> · {counted(rest.length, "more reason")}</span>}
        </span>
      )}
    </span>
  );
}

/** Approve the ticked rows, if they're low-risk: locked, with why, when none are. */
function BulkButton({ rows, onOpen }: { rows: DeskWithdrawal[]; onOpen: () => void }) {
  const low = rows.filter((r) => r.status === "review" && r.risk.level === "low").length;
  return (
    <Button
      size="sm"
      onClick={onOpen}
      disabled={!low}
      reason={!low ? "Only low-risk withdrawals can be approved together: open the others one by one." : undefined}
    >
      <CheckCheck aria-hidden /> Approve low-risk{low && low < rows.length ? ` (${low})` : ""}
    </Button>
  );
}

function BulkApprove({ rows, onClose, onDone }: { rows: DeskWithdrawal[]; onClose: () => void; onDone: () => void }) {
  const low = rows.filter((r) => r.status === "review" && r.risk.level === "low");
  const total = low.reduce((n, r) => n + r.amountKobo, 0);
  const left = rows.length - low.length;
  return (
    <ConfirmSheet
      open
      onClose={onClose}
      title={`Approve ${counted(low.length, "withdrawal")}`}
      subtitle="Each is approved on its own, with this reason, and sent to its bank at once."
      consequences={[
        `${money(total)} leaves ${low.length === 1 ? "1 wallet" : `${low.length} wallets`} for the businesses' own bank accounts.`,
        ...(left
          ? [
              `${counted(left, "other withdrawal")} ticked ${left === 1 ? "needs" : "need"} a look of its own and won't change.`,
            ]
          : []),
        "Every owner of each business is emailed.",
      ]}
      confirmLabel={`Approve ${money(total)}`}
      onConfirm={async (reason) => {
        const out = await authRequest<{ approved: number; skipped: { business: string; why: string }[] }>(
          "/api/withdrawals/bulk",
          "POST",
          { ids: low.map((r) => r.id), reason },
        );
        done(`${counted(out.approved, "withdrawal")} approved`, {
          description: out.skipped.length
            ? out.skipped.map((s) => `${s.business || "One"}: ${s.why}`).join(" ")
            : undefined,
        });
        onDone();
      }}
    >
      <ul aria-label="Approving" className="divide-y divide-line rounded-xl border border-line text-sm">
        {low.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0 truncate">{r.businessName}</span>
            <span className="num font-semibold">{money(r.amountKobo)}</span>
          </li>
        ))}
      </ul>
    </ConfirmSheet>
  );
}

/** Pages from the server: "51–100 of 240", previous and next. */
export function Pager({
  page,
  size,
  total,
  onPage,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-fg-muted">
      <p>
        <span className="num">
          {from.toLocaleString("en-NG")}–{to.toLocaleString("en-NG")}
        </span>{" "}
        of <span className="num">{total.toLocaleString("en-NG")}</span>
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft aria-hidden /> Previous
        </Button>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
