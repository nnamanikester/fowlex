"use client";

import * as React from "react";
import { Pill, Plus, Stethoscope, Syringe } from "lucide-react";

import { HealthFlow, type StockChoice } from "./health-flow";
import { HealthSheet } from "./health-sheet";
import { EmptyState, Panel } from "@/components/kit";
import { OnThisPhone } from "@/components/offline/on-this-phone";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BatchView } from "@/lib/batches/service";
import { formatRange } from "@/lib/dates";
import { type Dose, type DoseState, type HealthKind, KIND_LABELS, withdrawalEnds } from "@/lib/health/rules";
import type { WaitingHealth } from "@/lib/health/on-phone";
import type { HealthView } from "@/lib/health/service";
import { formatNaira } from "@/lib/money";

export type { StockChoice };

const day = (d: string) => formatRange({ from: d, to: d });

export const DOSE_STATE: Record<DoseState, { label: string; tone: BadgeTone }> = {
  given: { label: "Given", tone: "success" },
  due: { label: "Due", tone: "warning" },
  overdue: { label: "Overdue", tone: "danger" },
  upcoming: { label: "Upcoming", tone: "neutral" },
  "before-arrival": { label: "Before arrival", tone: "neutral" },
};
const KIND_ICON: Record<HealthKind, React.ReactNode> = {
  vaccination: <Syringe />,
  medication: <Pill />,
  "vet-visit": <Stethoscope />,
};

/** The batch's vaccination programme, and every vaccination, drug and vet visit recorded. */
export function HealthTab({
  batch,
  plan,
  events,
  today,
  canLog,
  canWrite,
  stock = [],
  waiting = [],
  onPhone = new Set(),
}: {
  batch: BatchView;
  plan: Dose[];
  events: HealthView[];
  today: string;
  canLog: boolean;
  canWrite: boolean;
  /** Drugs and vaccines in stock, to take from instead of buying. */
  stock?: StockChoice[];
  /** Records made on this phone and waiting to send: shown as "On this phone". */
  waiting?: WaitingHealth[];
  /** Doses of the programme given on this phone, waiting to send. */
  onPhone?: Set<string>;
}) {
  // A new record is the guided flow (from a due dose, or from Add); a saved one opens the full form to fix.
  const [flow, setFlow] = React.useState<{ dose: Dose | null } | null>(null);
  const [fixing, setFixing] = React.useState<HealthView | null>(null);

  return (
    <div className="space-y-4">
      <Panel
        title="Vaccination programme"
        description="Newcastle and Gumboro, on the days most broiler farms use."
        flush
      >
        <ul className="divide-y divide-line">
          {plan.map((d) => (
            <li key={d.key} className="flex items-center gap-3 px-5 py-3.5">
              <span className="num grid size-11 shrink-0 place-items-center rounded-xl bg-surface-muted text-center text-[11px] font-semibold leading-tight text-fg-muted">
                Day
                <span className="block text-base text-fg">{d.day}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-fg">{d.vaccine}</span>
                  {onPhone.has(d.key) ? (
                    <OnThisPhone />
                  ) : (
                    <Badge tone={DOSE_STATE[d.state].tone} dot>
                      {DOSE_STATE[d.state].label}
                    </Badge>
                  )}
                </span>
                <span className="block text-xs text-fg-muted">
                  {d.route} ·{" "}
                  {d.state === "given"
                    ? `given ${day(d.givenOn!)}`
                    : d.state === "before-arrival"
                      ? "due before the birds arrived"
                      : `${d.state === "overdue" ? "was due" : "due"} ${day(d.dueOn)}`}
                </span>
              </span>
              {canLog && (d.state === "due" || d.state === "overdue") && (
                <Button size="sm" onClick={() => setFlow({ dose: d })} aria-label={`Record ${d.vaccine}`}>
                  Record
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Health record"
        flush
        actions={
          canLog ? (
            <Button changes size="sm" variant="secondary" onClick={() => setFlow({ dose: null })}>
              <Plus /> Add
            </Button>
          ) : undefined
        }
      >
        {events.length || waiting.length ? (
          <ul className="divide-y divide-line">
            {waiting.map((w) => (
              <li key={w.requestId} className="flex items-start gap-3 px-5 py-3.5">
                <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-warning-subtle text-warning-fg [&_svg]:size-4">
                  {KIND_ICON[w.kind]}
                </span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block font-semibold text-fg">
                    {w.product || KIND_LABELS[w.kind]}
                    <span className="font-normal text-fg-subtle"> · {day(w.date)}</span>
                  </span>
                  <span className="block text-sm text-fg-muted">
                    {[KIND_LABELS[w.kind], w.route, w.dose, w.costKobo > 0 && formatNaira(w.costKobo)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {withdrawalEnds(w) && withdrawalEnds(w)! >= today && (
                    <span className="block text-sm font-medium text-warning-fg">
                      No sale until after {day(withdrawalEnds(w)!)}
                    </span>
                  )}
                  <OnThisPhone className="mt-1" />
                </span>
              </li>
            ))}
            {events.map((e) => {
              const ends = withdrawalEnds(e);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    disabled={!canLog}
                    onClick={() => setFixing(e)}
                    className="focus-ring flex w-full items-start gap-3 px-5 py-3.5 text-left enabled:hover:bg-surface-subtle"
                  >
                    <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-brand-subtle text-brand-fg [&_svg]:size-4">
                      {KIND_ICON[e.kind]}
                    </span>
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block font-semibold text-fg">
                        {e.product || KIND_LABELS[e.kind]}
                        <span className="font-normal text-fg-subtle"> · {day(e.date)}</span>
                      </span>
                      <span className="block text-sm text-fg-muted">
                        {[
                          KIND_LABELS[e.kind],
                          e.route,
                          e.dose,
                          e.givenBy && `by ${e.givenBy}`,
                          e.costKobo > 0 && formatNaira(e.costKobo),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {ends && (
                        <span
                          className={
                            ends >= today ? "block text-sm font-medium text-warning-fg" : "block text-sm text-fg-subtle"
                          }
                        >
                          No sale until after {day(ends)}
                        </span>
                      )}
                      {e.notes && <span className="block text-sm text-fg-subtle">{e.notes}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<Syringe />}
            title="Nothing recorded yet"
            description="Vaccinations, drugs and vet visits for this batch show here."
          />
        )}
      </Panel>

      {flow && (
        <HealthFlow
          batch={batch}
          plan={plan}
          events={events}
          stock={stock}
          today={today}
          dose={flow.dose}
          onClose={() => setFlow(null)}
        />
      )}
      {fixing && (
        <HealthSheet
          key={fixing.id}
          batch={batch}
          plan={plan}
          event={fixing}
          initial={{ ...fixing }}
          stock={stock}
          today={today}
          canDelete={canWrite}
          onClose={() => setFixing(null)}
        />
      )}
    </div>
  );
}
