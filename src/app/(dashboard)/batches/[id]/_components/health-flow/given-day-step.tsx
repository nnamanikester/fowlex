"use client";

import { DayStep, Question } from "@/components/flow";
import { type Dose } from "@/lib/health/rules";

export function GivenDayStep({
  date,
  setDate,
  today,
  placedOn,
  dose,
}: {
  date: string;
  setDate: (v: string) => void;
  today: string;
  placedOn: string;
  dose: Dose | null;
}) {
  return (
    <Question title="When was it given?">
      <DayStep
        value={date}
        onChange={setDate}
        today={today}
        min={placedOn}
        also={dose && dose.dueOn < today ? { label: "The day it was due", day: dose.dueOn } : null}
      />
    </Question>
  );
}
