"use client";

import { Choice, Question } from "@/components/flow";

import { type SimpleLogModel } from "./simple-log-actions";

/** Which days are logged. */
export function PeriodStep({ m }: { m: SimpleLogModel }) {
  const { period, setPeriod, setStartLevel, setLevel, at, batch, periods, go } = m;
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
