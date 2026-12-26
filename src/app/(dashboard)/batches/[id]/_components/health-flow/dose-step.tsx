"use client";

import { PickStep, Question } from "@/components/flow";
import { dayWords } from "@/lib/flows/words";
import { dueWords, OTHER_VACCINE } from "@/lib/health/flow";
import { type Dose } from "@/lib/health/rules";

export function DoseStep({
  open,
  doseKey,
  today,
  onPick,
}: {
  open: Dose[];
  doseKey: string | null;
  today: string;
  onPick: (id: string) => void;
}) {
  return (
    <Question title="Which vaccine?">
      <PickStep
        label="Search vaccines"
        value={doseKey}
        options={[
          ...open.map((d) => ({
            id: d.key,
            title: d.vaccine,
            detail: `Day ${d.day} · ${
              d.state === "overdue"
                ? `overdue, due ${dayWords(d.dueOn, today)}`
                : d.state === "due"
                  ? dueWords(d.dueOn, today).replace(/^is /, "")
                  : `not due until ${dayWords(d.dueOn, today)}`
            }`,
          })),
          { id: OTHER_VACCINE, title: "Another vaccine", detail: "Not in the programme" },
        ]}
        onPick={onPick}
      />
    </Question>
  );
}
