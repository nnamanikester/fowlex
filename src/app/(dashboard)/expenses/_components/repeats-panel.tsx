"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Repeat } from "lucide-react";

import { AmountStep, AnswerRow, Answers, CountStep, FlowSheet, QuestionSheet } from "@/components/flow";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ServerPager } from "@/components/tables/server-pager";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import { refreshWhenOnline, sendOrKeep } from "@/lib/offline/outbox";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import { formatNaira } from "@/lib/money";
import type { RecurringPage, RecurringView } from "@/lib/recurring/service";
import { ordinal, REPEATS_A_PAGE } from "@/lib/recurring/rules";
import { cn } from "@/lib/utils";
import { useAction } from "@/lib/use-action";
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

/**
 * A monthly repeat as its answers (docs/flows.md): how much each month and on which day, each a
 * question to change, and stopping it (or starting it again).
 */
function RepeatSheet({ repeat, onClose }: { repeat: RecurringView; onClose: () => void }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState<"amount" | "day" | null>(null);
  const [amount, setAmount] = React.useState<number | null>(repeat.amountKobo);
  const [dayOfMonth, setDayOfMonth] = React.useState(repeat.dayOfMonth);
  const action = useAction();
  const save = (change: Record<string, unknown>, message: string) =>
    void action.run(
      // Saved on the phone first: with no signal it's kept and sent once.
      () =>
        sendOrKeep(`/api/recurring/${repeat.id}`, change, {
          requestId: crypto.randomUUID(),
          label: `Monthly ${repeat.description || "repeat"}, changed`,
          method: "PATCH",
        }),
      {
        success: (sent) =>
          sent.queued ? `${message.replace(/\.$/, "")} on this phone. It sends by itself when you're online.` : message,
        onSuccess: () => {
          refreshWhenOnline(router);
          onClose();
        },
      },
    );
  const note = "Changes apply from the next one.";

  if (asking)
    return (
      <QuestionSheet
        title={asking === "amount" ? "Change the amount" : "Change the day"}
        question={
          asking === "amount"
            ? `How much is ${repeat.description} each month?`
            : `Which day of the month is ${repeat.description} made?`
        }
        hint={asking === "amount" ? note : `The last day in shorter months. ${note}`}
        onClose={onClose}
        onBack={() => {
          setAmount(repeat.amountKobo);
          setDayOfMonth(repeat.dayOfMonth);
          action.clear();
          setAsking(null);
        }}
        busy={action.busy}
        problem={action.failure?.message}
        save={{
          label: "Save",
          loading: action.busy,
          onClick: () => save({ amountKobo: amount, dayOfMonth }, `${repeat.description} saved.`),
        }}
      >
        {asking === "amount" ? (
          <AmountStep
            id="amountKobo"
            label="Each month"
            value={amount}
            onChange={(k) => {
              action.clear();
              setAmount(k);
            }}
            invalid={action.failure?.field === "amountKobo"}
          />
        ) : (
          <CountStep
            id="dayOfMonth"
            label="On day"
            unit="day"
            min={1}
            max={31}
            quick={[1, 15, 28]}
            value={dayOfMonth}
            onChange={(n) => {
              action.clear();
              setDayOfMonth(n);
            }}
            invalid={action.failure?.field === "dayOfMonth"}
          />
        )}
      </QuestionSheet>
    );

  return (
    <FlowSheet
      title={repeat.description}
      onClose={() => !action.busy && onClose()}
      step="answers"
      order={["answers"]}
      bar={
        <div className="space-y-2">
          {action.failure && (
            <p role="alert" className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-fg">
              {action.failure.message}
            </p>
          )}
          <Button
            changes
            variant="secondary"
            size="lg"
            fullWidth
            loading={action.busy}
            onClick={() =>
              save(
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
      <div className="space-y-4">
        <Answers>
          <AnswerRow label="Each month" value={formatNaira(repeat.amountKobo)} onChange={() => setAsking("amount")} />
          <AnswerRow label="On day" value={`The ${ordinal(repeat.dayOfMonth)}`} onChange={() => setAsking("day")} />
        </Answers>
        <p className="text-sm text-fg-muted">
          Each month&apos;s is made on its day, waiting for an owner to approve it, and owed until it&apos;s paid.
        </p>
      </div>
    </FlowSheet>
  );
}
