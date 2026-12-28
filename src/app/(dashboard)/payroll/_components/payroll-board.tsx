"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, Wallet } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState, Panel } from "@/components/kit";
import { ListPager } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { NeedsSignal } from "@/components/offline/needs-signal";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import { monthName } from "@/lib/people/advance-rules";
import { PAY_STATE_LABELS, type PayState } from "@/lib/payroll/rules";
import type { Paged } from "@/lib/paging";
import type { RunView } from "@/lib/payroll/service";

/** Why working out a month's pay waits for a signal. */
export const START_NEEDS_SIGNAL =
  "Everyone's pay is worked out from their attendance and advances, which may still be on other phones.";

export const STATE_TONE: Record<PayState, "neutral" | "warning" | "info" | "success"> = {
  draft: "neutral",
  "to-pay": "warning",
  "part-paid": "info",
  paid: "success",
};

/** Each month's pay, newest first, a page at a time, and starting the next one. */
export function PayrollBoard({
  runs: page,
  startable,
  hasPeople,
  canStart,
}: {
  runs: Paged<RunView>;
  /** The months whose pay can be started: this month, and last month if it was never started. */
  startable: string[];
  hasPeople: boolean;
  canStart: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const runs = page.rows;

  const start = async (period: string) => {
    setBusy(period);
    setFailure(null);
    try {
      const run = await apiRequest<RunView>("/api/payroll", "POST", { period });
      router.push(`/payroll/${run.id}?pay=1`);
    } catch (e) {
      setFailure(e as AuthError);
      setBusy(null);
    }
  };

  if (!hasPeople && !page.total)
    return (
      <Panel>
        <EmptyState
          icon={<Wallet />}
          title="No one to pay yet"
          description="Add the people who work on the farm and how they're paid. Payroll works out everyone's pay from there."
          action={
            <LinkButton size="sm" href="/people">
              Go to People
            </LinkButton>
          }
        />
      </Panel>
    );

  return (
    <div className="space-y-4">
      {failure && <FormAlert title={failure.message} />}
      {canStart && hasPeople && startable.length > 0 && (
        // Everyone's pay comes from their attendance and advances, which may still be on other phones.
        <NeedsSignal reason={START_NEEDS_SIGNAL}>
          {(noSignal) => (
            <div className="flex flex-col gap-2 sm:flex-row">
              {startable.map((p, i) => (
                <Button
                  changes
                  key={p}
                  size="lg"
                  variant={i === 0 ? "primary" : "secondary"}
                  loading={busy === p}
                  disabled={noSignal}
                  reason={noSignal ? `Needs a signal. ${START_NEEDS_SIGNAL}` : undefined}
                  onClick={() => void start(p)}
                >
                  <Plus /> Work out {monthName(p).split(" ")[0]}&apos;s pay
                </Button>
              ))}
            </div>
          )}
        </NeedsSignal>
      )}
      {page.total === 0 ? (
        <Panel>
          <EmptyState
            icon={<Wallet />}
            title="No pay worked out yet"
            description="Start this month's pay: everyone's pay is worked out from their salary, attendance, batches and advances, for you to check and approve."
          />
        </Panel>
      ) : (
        <Panel flush>
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/payroll/${r.id}`}
                  className="focus-ring flex items-center gap-3 px-5 py-4 hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block font-semibold text-fg">{monthName(r.period)}</span>
                    <span className="block text-xs text-fg-muted">
                      {r.totals.people === 1 ? "1 person" : `${r.totals.people} people`}
                    </span>
                  </span>
                  <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                    <span className="block font-semibold text-fg">{formatNaira(r.totals.netKobo)}</span>
                    <Badge tone={STATE_TONE[r.payState]}>{PAY_STATE_LABELS[r.payState]}</Badge>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <ListPager page={page.page} size={page.size} total={page.total} />
    </div>
  );
}
