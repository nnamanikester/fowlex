"use client";

import { House } from "lucide-react";

import { Choice, Question } from "@/components/flow";
import { ageOn } from "@/lib/batches/rules";

import { n } from "./helpers";
import { type SimpleLogModel } from "./simple-log-actions";

/** Which batch. */
export function BatchStep({ m }: { m: SimpleLogModel }) {
  const { batches, today, batchId, setBatchId, setPeriod, setStartLevel, setLevel, at, go } = m;
  return (
    <>
      {at === "batch" && (
        <Question title="Which batch?">
          <div className="grid gap-3">
            {batches.map((b) => (
              <Choice
                key={b.id}
                selected={b.id === batchId}
                onSelect={() => {
                  setBatchId(b.id);
                  setPeriod(null);
                  setStartLevel(null);
                  setLevel(null);
                  go("period");
                }}
                title={b.code}
                detail={`${b.houseName} · Day ${ageOn(b, today)} · ${n(b.liveBirds)} birds`}
                icon={<House aria-hidden />}
              />
            ))}
          </div>
        </Question>
      )}
    </>
  );
}
