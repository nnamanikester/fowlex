"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Repeat } from "lucide-react";
import { toast } from "sonner";

import { Field } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { ServerPager } from "@/components/tables/server-pager";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import { formatNaira } from "@/lib/money";
import type { RecurringPage, RecurringView } from "@/lib/recurring/service";
import { ordinal, REPEATS_A_PAGE } from "@/lib/recurring/rules";
import { cn } from "@/lib/utils";
import { useFeature } from "@/lib/workspace";

const day = (d: string) => formatRange({ from: d, to: d });

/** No monthly repeats yet. */
export const NO_REPEATS: RecurringPage = { rows: [], total: 0, page: 1, size: REPEATS_A_PAGE, monthlyKobo: 0 };

/**
 * Monthly repeats (rent, security, internet): when each is next made, and changing or stopping it.
 * The server sends the first page; later pages are read from `/api/recurring` as they're asked for.
 */
export function RepeatsPanel({
  recurring,
  categories,
  canWrite,
}: {
  recurring: RecurringPage;
  categories: CategoryView[];
  canWrite: boolean;
}) {
  // Monthly repeats are recurring expenses: without them in the plan, there's nothing to show.
  const included = useFeature("recurring");
  const [editing, setEditing] = React.useState<RecurringView | null>(null);
  const [page, setPage] = React.useState(1);
  const [later, setLater] = React.useState<RecurringPage | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  React.useEffect(() => {
    if (page === 1) return;
    let live = true;
    apiRequest<RecurringPage>(`/api/recurring?page=${page}&size=${recurring.size}`, "GET").then(
      (data) => {
        if (!live) return;
        setLater(data);
        setFailure(null);
      },
      (e: AuthError) => live && setFailure(e),
    );
    return () => {
      live = false;
    };
    // Read again when the server's page one changes (after a repeat is saved), so a later page is fresh too.
  }, [page, recurring]);
  // Page one is the server's; a later page is the one read for it (page one, dimmed, until it comes).
  const shown = page !== 1 && later?.page === page ? later : recurring;
  const loading = shown.page !== page && !failure;
  if (!included || !recurring.total) return null;
  return (
    <>
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Repeat className="size-4 text-fg-muted" aria-hidden /> Repeats every month
          </span>
        }
        description={`${formatNaira(recurring.monthlyKobo)} a month, made on the day each is due.`}
        flush
      >
        <ul className={cn("divide-y divide-line", loading && "opacity-60 transition-opacity")} aria-busy={loading}>
          {shown.rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => setEditing(r)}
                className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-surface-subtle"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-fg">{r.description}</span>
                    {!r.active && <Badge>Stopped</Badge>}
                  </span>
                  <span className="block text-xs text-fg-muted">
                    {categoryName(categories, r.category)} ·{" "}
                    {r.active ? `next on ${day(r.nextDue)}` : `was on the ${ordinal(r.dayOfMonth)}`}
                  </span>
                </span>
                <span className="num shrink-0 font-semibold text-fg">{formatNaira(r.amountKobo)}</span>
              </button>
            </li>
          ))}
        </ul>
        {(failure || recurring.total > recurring.size) && (
          <div className="space-y-2 border-t border-line px-5 py-3">
            {failure && <p className="text-sm text-danger-fg">{failure.message}</p>}
            <ServerPager
              page={page}
              size={recurring.size}
              total={recurring.total}
              onPage={(p) => {
                setFailure(null);
                setPage(p);
              }}
            />
          </div>
        )}
      </Panel>
      {editing && <RepeatSheet key={editing.id} repeat={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RepeatSheet({ repeat, onClose }: { repeat: RecurringView; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = React.useState<number | null>(repeat.amountKobo);
  const [dayOfMonth, setDayOfMonth] = React.useState(String(repeat.dayOfMonth));
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const save = async (change: Record<string, unknown>, message: string) => {
    setBusy(true);
    setFailure(null);
    try {
      await apiRequest(`/api/recurring/${repeat.id}`, "PATCH", change);
      toast.success(message);
      router.refresh();
      onClose();
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title={repeat.description}
      subtitle="Repeats every month"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={{ failure }} />
          <Button
            size="lg"
            fullWidth
            loading={busy}
            onClick={() =>
              void save({ amountKobo: amount, dayOfMonth: Number(dayOfMonth) }, `${repeat.description} saved.`)
            }
          >
            Save changes
          </Button>
          <Button
            changes
            variant="ghost"
            fullWidth
            disabled={busy}
            onClick={() =>
              void save(
                { active: !repeat.active },
                repeat.active ? `${repeat.description} stopped.` : `${repeat.description} repeats again.`,
              )
            }
          >
            {repeat.active ? "Stop repeating" : "Start repeating again"}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="amountKobo"
            label="Each month"
            error={failure?.field === "amountKobo" ? failure.message : undefined}
          >
            {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
          </Field>
          <Field
            id="dayOfMonth"
            label="On day"
            error={failure?.field === "dayOfMonth" ? failure.message : undefined}
            hint="The last day in shorter months"
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                maxLength={2}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value.replace(/\D/g, ""))}
              />
            )}
          </Field>
        </div>
        <p className="text-sm text-fg-muted">
          Each month&apos;s is made on its day, waiting for an owner to approve it, and owed until it&apos;s paid.
          Changes apply from the next one.
        </p>
      </div>
    </Sheet>
  );
}
