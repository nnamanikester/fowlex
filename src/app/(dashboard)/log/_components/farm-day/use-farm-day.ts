"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useWaiting } from "@/components/offline/on-this-phone";
import { useBatchesOnPhone } from "@/components/offline/use-batches-on-phone";
import type { BatchView } from "@/lib/batches/service";
import { apiRequest, asProblem, type AuthError } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import type { FarmDayView } from "@/lib/logs/farm-day";
import { FARM_DAYS, type FarmDayInput } from "@/lib/logs/farm-day/rules";
import { refreshWhenOnline, sendOrKeep } from "@/lib/offline/outbox";

import {
  answersFrom,
  bodyOf,
  type BatchAnswer,
  type DayAnswers,
  type DayBatch,
  NO_ANSWER,
  problemOf,
  sentenceOf,
  type Step,
  stepsOf,
} from "./plan";
import { type FinAnswer, NO_FIN, type StoreItem } from "./store-plan";
import { type Due, dueFor, type EggAnswer, type MedAnswer, type MedItem, NO_EGGS, NO_MED } from "./given";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const fresh = (date: string): DayAnswers => ({
  date,
  fine: null,
  wrong: [],
  batches: {},
  medAny: null,
  medicine: [],
  eggs: {},
  storeAny: null,
  finished: [],
  bought: [],
  weights: {},
});

/** The day's log as it stands: saved, waiting on this phone, or being said now. */
export type Mode =
  { kind: "asking" } | { kind: "logged" } | { kind: "done"; sentence: string; offline: boolean; requestId: string };

export type FarmDayProps = {
  batches: DayBatch[];
  today: string;
  /** Today's farm day as saved, if it is. */
  saved: FarmDayView | null;
  /** The medicine and vaccines in the store. */
  medicines?: MedItem[];
  /** The vaccines due today on each batch's programme. */
  due?: Due[];
  /** What the store counts (feed, shavings, charcoal…): what can finish. */
  store?: StoreItem[];
};

/** The farm's day: the answers, where it is, and saving it (through the outbox, so it waits with no signal). */
export function useFarmDay({
  batches: fromServer,
  today,
  saved: savedToday,
  medicines = [],
  due = [],
  store = [],
}: FarmDayProps) {
  // Batches placed on this phone with no signal are in the farm's day at once, the day waiting behind them.
  const all = useBatchesOnPhone(fromServer as BatchView[], today) as DayBatch[];
  const router = useRouter();
  const [answers, setAnswers] = React.useState<DayAnswers>(() => fresh(today));
  const [saved, setSaved] = React.useState<FarmDayView | null>(savedToday);
  const [pickDay, setPickDay] = React.useState(false);
  // Opens on what's logged already (saved, or waiting on this phone), else on the first question.
  const [mode, setMode] = React.useState<Mode>({ kind: "logged" });
  const [at, setAt] = React.useState<Step>("alright");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [requestId, setRequestId] = React.useState(newRequestId);
  // Changing a saved day: the version it was opened at.
  const [version, setVersion] = React.useState<number | undefined>(undefined);
  const waitingDays = useWaiting(FARM_DAYS);
  const waiting = waitingDays.find((q) => q.body.date === answers.date);
  const date = answers.date;

  // Batches with birds on the day: placed by then, and not those logged on their own that day.
  const kept = React.useMemo(() => (saved && saved.date === date ? saved.kept : []), [saved, date]);
  const batches = React.useMemo(
    () => all.filter((b) => b.placedOn <= date && !kept.some((k) => k.batchId === b.id)),
    [all, date, kept],
  );
  const steps = stepsOf(answers, batches, { pickDay });
  // What's logged already for the day: saved, or waiting on this phone.
  const logged = mode.kind === "logged" && (!!(saved && saved.date === date) || !!waiting);
  const index = Math.max(0, steps.indexOf(at));
  const problem = problemOf(at, answers, batches);
  const sentence = sentenceOf(answers, batches);

  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    setAt(step);
    window.scrollTo?.({ top: 0 });
  };
  const next = () => {
    setTried(true);
    if (problem) return;
    go(steps[index + 1]);
  };
  const back = index > 0 ? () => go(steps[index - 1]) : null;

  /** Everything alright: the answer, and on (to the check when it's yes). */
  const answerFine = (fine: boolean) => {
    const wrong = fine ? [] : batches.length === 1 ? [batches[0].id] : answers.wrong;
    const next = { ...answers, fine, wrong };
    setAnswers(next);
    const order = stepsOf(next, batches, { pickDay });
    go(order[order.indexOf("alright") + 1]);
  };
  const tick = (id: string) =>
    setAnswers((a) => ({
      ...a,
      wrong: a.wrong.includes(id)
        ? a.wrong.filter((w) => w !== id)
        : batches.map((b) => b.id).filter((b) => b === id || a.wrong.includes(b)),
    }));
  /** Medicine given: yes opens the first one to choose; no goes on. */
  const answerMed = (yes: boolean) => {
    const next = { ...answers, medAny: yes, medicine: yes && !answers.medicine.length ? [NO_MED] : answers.medicine };
    setAnswers(next);
    const order = stepsOf(next, batches, { pickDay });
    go(order[order.indexOf("medicine") + 1]);
  };
  const setMed = (i: number, change: Partial<MedAnswer>) =>
    setAnswers((a) => ({ ...a, medicine: a.medicine.map((m, j) => (j === i ? { ...m, ...change } : m)) }));
  /** The medicine chosen (or just added): the batches due a dose it's for are ticked to start. */
  const pickMed = (i: number, item: MedItem & { queued?: string }) => {
    const dueHere = date === today ? dueFor(item, due) : [];
    setMed(i, {
      itemId: item.id,
      name: item.name,
      unit: item.unit,
      queued: item.queued,
      batchIds: dueHere.length ? dueHere : batches.length === 1 ? [batches[0].id] : [],
    });
    go(`med:${i}:batches`);
  };
  /** Anything else given: another to choose, or on. */
  const moreMed = (yes: boolean) => {
    if (yes) {
      const i = answers.medicine.length;
      setAnswers((a) => ({ ...a, medicine: [...a.medicine, NO_MED] }));
      return go(`med:${i}:which`);
    }
    go(steps[index + 1]);
  };
  /** Anything from the store: something finished opens the first to choose; no goes on. */
  const answerStore = (yes: boolean) => {
    const next = {
      ...answers,
      storeAny: yes,
      finished: yes && !answers.finished.length ? [NO_FIN] : answers.finished,
    };
    setAnswers(next);
    const order = stepsOf(next, batches, { pickDay });
    go(order[order.indexOf("store") + 1]);
  };
  const setFin = (i: number, change: Partial<FinAnswer>) =>
    setAnswers((a) => ({ ...a, finished: a.finished.map((f, j) => (j === i ? { ...f, ...change } : f)) }));
  const pickFin = (i: number, item: StoreItem) => {
    setFin(i, { itemId: item.id, name: item.name, unit: item.unit });
    go(`fin:${i}:how`);
  };
  /** Anything else finished: another to choose, or on. */
  const moreFin = (yes: boolean) => {
    if (yes) {
      const i = answers.finished.length;
      setAnswers((a) => ({ ...a, finished: [...a.finished, NO_FIN] }));
      return go(`fin:${i}:which`);
    }
    go(steps[index + 1]);
  };
  /** Bought from inside the log: said in the sentence (the purchase itself is saved by its own flow). */
  const addBought = (words: string) => setAnswers((a) => ({ ...a, bought: [...a.bought, words] }));
  /** A weight typed, or Skip (null) and on. */
  const setWeight = (id: string, kg: number | null) =>
    setAnswers((a) => ({ ...a, weights: { ...a.weights, [id]: kg } }));
  const skipWeight = (id: string) => {
    setWeight(id, null);
    go(steps[index + 1]);
  };
  const setEggs = (id: string, change: Partial<EggAnswer>) =>
    setAnswers((a) => ({ ...a, eggs: { ...a.eggs, [id]: { ...(a.eggs[id] ?? NO_EGGS), ...change } } }));
  const setBatch = (id: string, change: Partial<BatchAnswer>) =>
    setAnswers((a) => ({ ...a, batches: { ...a.batches, [id]: { ...(a.batches[id] ?? NO_ANSWER), ...change } } }));

  /** Another day: what's saved for it (with a signal) opens as it was. */
  const chooseDay = async (day: string) => {
    setAnswers(fresh(day));
    setVersion(undefined);
    setRequestId(newRequestId());
    setMode({ kind: "logged" });
    if (day === today) return setSaved(savedToday);
    try {
      const { day: found } = await apiRequest<{ day: FarmDayView | null }>(`${FARM_DAYS}?date=${day}`, "GET");
      setSaved(found);
    } catch {
      // No signal: it's logged as new, and the server says if it was logged already.
      setSaved(null);
    }
  };

  /** Opens the saved day (or the one waiting on this phone) to change it. */
  const change = () => {
    if (waiting) {
      setAnswers(answersFrom(waiting.body as FarmDayInput, medicines, store));
      setRequestId(waiting.requestId);
      setVersion(waiting.version);
    } else if (saved) {
      setAnswers(answersFrom(saved.answers, medicines, store));
      setVersion(saved.version);
      setRequestId(newRequestId());
    }
    setMode({ kind: "asking" });
    go("alright");
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    const { body, files, after } = bodyOf(answers, batches);
    // Already waiting on this phone: saving changes that one, never a second.
    const id = waiting?.requestId ?? requestId;
    try {
      const sent = await sendOrKeep<FarmDayView>(FARM_DAYS, body as unknown as Record<string, unknown>, {
        requestId: id,
        label: `The farm's day, ${formatRange({ from: date, to: date })}`,
        version: version ?? waiting?.version,
        files,
        after,
      });
      if (!sent.queued) {
        setSaved(sent.result);
        refreshWhenOnline(router);
      }
      setMode({ kind: "done", sentence, offline: sent.queued, requestId: id });
    } catch (e) {
      const p = asProblem(e);
      // Logged on another phone a moment ago: open what's saved, to change it there.
      if (p.code === "day_logged") {
        try {
          const { day: found } = await apiRequest<{ day: FarmDayView | null }>(`${FARM_DAYS}?date=${date}`, "GET");
          if (found) {
            setSaved(found);
            setMode({ kind: "logged" });
          }
        } catch {
          // Shown as it is below.
        }
      }
      setFailure(p);
    } finally {
      setBusy(false);
    }
  };

  /** Logging an earlier day: which day first. */
  const earlier = () => {
    setPickDay(true);
    setMode({ kind: "asking" });
    go("day");
  };

  /** After saving: start again on the same day, opened. */
  const reset = () => {
    setAnswers(fresh(today));
    setPickDay(false);
    setSaved((s) => (s && s.date === today ? s : savedToday));
    setRequestId(newRequestId());
    setVersion(undefined);
    setMode({ kind: "logged" });
  };

  return {
    all,
    batches,
    kept,
    today,
    date,
    answers,
    saved,
    waiting,
    mode,
    logged,
    at,
    steps,
    index,
    problem,
    tried,
    busy,
    failure,
    sentence,
    pickDay,
    earlier,
    go,
    next,
    back,
    answerFine,
    tick,
    setBatch,
    medicines,
    due,
    answerMed,
    setMed,
    pickMed,
    moreMed,
    setEggs,
    setWeight,
    skipWeight,
    store,
    answerStore,
    setFin,
    pickFin,
    moreFin,
    addBought,
    chooseDay,
    change,
    save,
    reset,
  };
}

export type FarmDayModel = ReturnType<typeof useFarmDay>;
