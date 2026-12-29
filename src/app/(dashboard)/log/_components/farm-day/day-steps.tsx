"use client";

import { CalendarDays, CircleAlert, CircleCheck, House } from "lucide-react";

import { Choice, DayStep, Question } from "@/components/flow";
import { Stagger } from "@/components/onboarding/motion";
import { formatRange } from "@/lib/dates";
import { counted } from "@/lib/words";

import { type FarmDayModel } from "./use-farm-day";

const dayName = (date: string, today: string) =>
  date === today ? "today" : `on ${formatRange({ from: date, to: date }).replace(/ \d{4}$/, "")}`;

/** Which day, when logging an earlier one. */
export function WhichDay({ m }: { m: FarmDayModel }) {
  return (
    <Question title="Which day are you logging?">
      <DayStep value={m.date} today={m.today} onChange={(day) => void m.chooseDay(day)} />
    </Question>
  );
}

/** The first question: is everything alright? Yes is one tap, for every batch. */
export function Alright({ m }: { m: FarmDayModel }) {
  const { answers, batches, kept, date, today } = m;
  const many = batches.length > 1;
  return (
    <Question
      title={`Is everything alright on the farm ${dayName(date, today)}?`}
      hint={
        many
          ? `${counted(batches.length, "batch", "batches")}: no deaths, eating and drinking as normal.`
          : "No deaths, eating and drinking as normal."
      }
    >
      <Stagger className="grid gap-3" from={1}>
        <Choice
          selected={answers.fine === true}
          tone="success"
          onSelect={() => m.answerFine(true)}
          title="Yes, all fine"
          detail={many ? "Every batch" : batches[0]?.code}
          icon={<CircleCheck aria-hidden />}
        />
        <Choice
          selected={answers.fine === false}
          tone="warning"
          onSelect={() => m.answerFine(false)}
          title="Something's wrong"
          detail={many ? "Choose the batches next" : "Some died, or they don't look well"}
          icon={<CircleAlert aria-hidden />}
        />
      </Stagger>
      {kept.length > 0 && (
        <p className="text-base text-fg-muted">
          {kept.map((k) => k.code).join(", ")} {kept.length === 1 ? "was" : "were"} logged on its own{" "}
          {dayName(date, today)}, and stays as it is.
        </p>
      )}
      {!m.pickDay && (
        <button
          type="button"
          onClick={m.earlier}
          className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg text-base font-semibold text-brand-fg underline-offset-4 hover:underline"
        >
          <CalendarDays className="size-5" aria-hidden />
          Logging an earlier day?
        </button>
      )}
    </Question>
  );
}

/** Which batches weren't alright: tick one or more, by house and batch. The rest are fine. */
export function WhichBatches({ m }: { m: FarmDayModel }) {
  const { batches, answers } = m;
  return (
    <Question title="Which batches?" hint="Tick each one that isn't alright. The rest are fine.">
      <Stagger className="grid gap-3" from={1}>
        {batches.map((b) => (
          <Choice
            key={b.id}
            mark="check"
            selected={answers.wrong.includes(b.id)}
            onSelect={() => m.tick(b.id)}
            title={b.code}
            detail={`${b.houseName} · ${counted(b.liveBirds, "bird")}`}
            icon={<House aria-hidden />}
          />
        ))}
      </Stagger>
    </Question>
  );
}
