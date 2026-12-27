"use client";

import { CountStep, Question } from "@/components/flow";
import { meatWords } from "@/lib/health/flow";

export function WithdrawalStep({
  withdrawal,
  setWithdrawal,
  date,
  today,
}: {
  withdrawal: number;
  setWithdrawal: (v: number) => void;
  date: string;
  today: string;
}) {
  return (
    <Question
      title="How many days before these birds can be sold for meat?"
      hint="It's on the label, often as the “withdrawal period”. 0 if the label says none."
    >
      <div className="space-y-4">
        <CountStep
          id="health-withdrawal"
          label="Days"
          unit="days"
          value={withdrawal}
          onChange={setWithdrawal}
          min={0}
          max={90}
        />
        <p className="text-base text-fg-muted" aria-live="polite">
          {withdrawal > 0 ? meatWords(date, withdrawal, today) : "They can go for meat at any time."}
        </p>
      </div>
    </Question>
  );
}
