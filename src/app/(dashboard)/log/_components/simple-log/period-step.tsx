"use client";

import { Choice, Question } from "@/components/flow";

import { numbersOf, waitingLogFor } from "@/lib/logs/offline";

import { type SimpleLogModel } from "./simple-log-actions";

/** Which days are logged. */
export function PeriodStep({ m }: { m: SimpleLogModel }) {
  const { period, setPeriod, setStartLevel, setLevel, at, batch, periods, go, waitingLogs } = m;
  const { setDeaths, setSick, setCulls, setNotes } = m;
  return (
    <>
      {at === "period" && batch && (
        <Question title="Which days are you logging?" hint={`${batch.code} · ${batch.houseName}`}>
          <div className="grid gap-3">
            {periods(batch).map((p) => (
              <Choice
                key={p.label}
                selected={!!p.period && period?.key === p.period.key}
                disabledReason={p.reason}
                onSelect={() => {
                  setPeriod(p.period);
                  setStartLevel(null);
                  setLevel(null);
                  // Already logged on this phone, waiting to send: it opens with its numbers, to change.
                  const waiting = p.period && waitingLogFor(waitingLogs, batch.id, p.period.from, p.period.to);
                  if (waiting) {
                    const n = numbersOf(waiting.body);
                    setDeaths(n.deaths);
                    setSick(n.sick);
                    setCulls(n.culls);
                    setNotes(typeof waiting.body.notes === "string" ? waiting.body.notes : "");
                  }
                  go("normal");
                }}
                title={p.label}
                detail={p.detail}
              />
            ))}
          </div>
        </Question>
      )}
    </>
  );
}
