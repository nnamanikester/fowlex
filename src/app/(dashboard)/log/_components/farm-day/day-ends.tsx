"use client";

import { CircleCheck, CloudOff, PencilLine } from "lucide-react";

import { ConfirmSentence, FlowDone, Question } from "@/components/flow";
import { InstallBanner } from "@/components/install/install-banner";
import { NotifyNudge } from "@/components/notify/notify-nudge";
import { Button } from "@/components/ui/button";
import { formatRange } from "@/lib/dates";
import type { FarmDayInput } from "@/lib/logs/farm-day/rules";

import { answersFrom, sentenceOf } from "./plan";
import { type FarmDayModel } from "./use-farm-day";

const dayWords = (date: string, today: string) =>
  date === today ? "Today" : formatRange({ from: date, to: date }).replace(/ \d{4}$/, "");

/** The check before saving: the day in one sentence. */
export function CheckDay({ m }: { m: FarmDayModel }) {
  return (
    <Question title="Is this right?">
      <ConfirmSentence>{m.sentence}</ConfirmSentence>
    </Question>
  );
}

/** Saved (or kept on this phone): the sentence, and the moment to suggest reminders and the home screen. */
export function DayDone({ m }: { m: FarmDayModel }) {
  if (m.mode.kind !== "done") return null;
  const { sentence, offline, requestId } = m.mode;
  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      <FlowDone
        offline={offline}
        requestId={requestId}
        actions={
          <Button size="lg" variant="secondary" fullWidth changes={false} onClick={m.reset}>
            Done
          </Button>
        }
      >
        <ConfirmSentence>{sentence}</ConfirmSentence>
      </FlowDone>
      {!offline && <NotifyNudge />}
      <InstallBanner placement="after-log" />
    </div>
  );
}

/** The day is logged already (saved, or waiting on this phone): what it said, and Change it. */
export function DayLogged({ m }: { m: FarmDayModel }) {
  const { saved, waiting, date, today, all } = m;
  const answers = waiting
    ? answersFrom(waiting.body as FarmDayInput, m.medicines, m.store)
    : answersFrom(
        saved && saved.date === date ? saved.answers : { date, batches: [], medicine: [], finished: [] },
        m.medicines,
        m.store,
      );
  const shown = all.filter((b) => b.placedOn <= date && !m.kept.some((k) => k.batchId === b.id));
  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      <div className="space-y-4 text-center">
        <span
          className={
            waiting
              ? "mx-auto grid size-16 place-items-center rounded-full bg-warning-subtle text-warning-fg"
              : "mx-auto grid size-16 place-items-center rounded-full bg-success-subtle text-success-fg"
          }
        >
          {waiting ? <CloudOff className="size-8" aria-hidden /> : <CircleCheck className="size-8" aria-hidden />}
        </span>
        <h2 className="font-display text-2xl font-bold text-fg-heading">{dayWords(date, today)} is logged</h2>
        {waiting && <p className="text-fg-muted">On this phone, waiting to send. Changing it changes that one.</p>}
      </div>
      <ConfirmSentence>
        {sentenceOf(answers, shown)}
        {m.kept.length > 0 &&
          ` ${m.kept.map((k) => `${k.code}: ${k.deaths} died${k.culls ? `, ${k.culls} culled` : ""}`).join(". ")} (logged on its own).`}
      </ConfirmSentence>
      <Button size="lg" fullWidth onClick={m.change}>
        <PencilLine /> Change it
      </Button>
      {!m.pickDay && date === today && (
        <Button size="lg" variant="ghost" fullWidth changes={false} onClick={m.earlier}>
          Log an earlier day
        </Button>
      )}
    </div>
  );
}
