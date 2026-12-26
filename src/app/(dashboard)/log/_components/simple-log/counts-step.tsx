"use client";

import { Count, Question } from "@/components/flow";

import { type SimpleLogModel } from "./simple-log-actions";

/** How many fell sick, died or were culled. */
export function CountsStep({ m }: { m: SimpleLogModel }) {
  const { deaths, setDeaths, sick, setSick, culls, setCulls, at, tried, errors } = m;
  return (
    <>
      {at === "counts" && (
        <Question title="What happened?">
          <div className="space-y-6">
            <Count
              id="sick"
              label="How many fell sick?"
              unit="Sick bird"
              value={sick}
              onChange={setSick}
              invalid={tried && !!errors.sick}
            />
            <Count
              id="deaths"
              label="How many died?"
              unit="Death"
              value={deaths}
              onChange={setDeaths}
              invalid={tried && !!errors.deaths}
            />
            <Count
              id="culls"
              label="How many were culled (taken out sick or weak)?"
              unit="Cull"
              value={culls}
              onChange={setCulls}
              invalid={tried && !!errors.culls}
            />
          </div>
        </Question>
      )}
    </>
  );
}
