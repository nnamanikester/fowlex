"use client";

import { asProblem } from "@/lib/auth/client";
import { LOGS, waitingLogFor } from "@/lib/logs/offline";
import { queuedOf, sendOrKeep } from "@/lib/offline/outbox";
import { type LogInput, spanLabel } from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";

import { STEP_OF, type Step, day, newRequestId } from "./helpers";
import { type SimpleLogPlan } from "./simple-log-plan";
import { type SimpleLogState } from "./use-simple-log";

/** What stops each step, going on, starting again, and saving. */
export function simpleLogActions(s: SimpleLogState & SimpleLogPlan) {
  const {
    today,
    router,
    period,
    setPeriod,
    normal,
    setNormal,
    setDeaths,
    setSick,
    setCulls,
    setEggTrays,
    setEggsLoose,
    setCracked,
    setOpened,
    setStartLevel,
    level,
    setLevel,
    setNotes,
    given,
    setGiven,
    setVials,
    medAny,
    setMedAny,
    setMedQty,
    setMedPart,
    setMedOther,
    usedAny,
    setUsedAny,
    setUsedQty,
    setUsedPart,
    weighed,
    setWeighed,
    weightKg,
    setWeightKg,
    firstStep,
    at,
    setAt,
    setMore,
    setTried,
    setBusy,
    setFailure,
    setDone,
    requestId,
    setRequestId,
    setSavedHere,
    waitingLogs,
    batch,
    due,
    asksFeed,
    steps,
    index,
    go,
    start,
    body,
    errors,
    vaccines,
    medicine,
    summary,
  } = s;
  // What stops each step going on, said on its Next button.
  const blocker: Partial<Record<Step, string>> = {
    batch: batch ? undefined : "Choose the house first.",
    period: period ? undefined : "Choose today, last week or last month first.",
    normal: normal === null ? "Say whether everything was normal first." : undefined,
    counts: errors.sick ?? errors.deaths,
    eggs: errors.eggs,
    feed: !asksFeed
      ? undefined
      : start === null
        ? "Show how full the bag was at the start first."
        : level === null
          ? "Show how full the bag is now first."
          : (errors.bagLeft ?? errors.feedBags),
    vaccines: due.every((d) => d.key in given) ? undefined : "Say whether each vaccine was given first.",
    medicine:
      medAny === null
        ? "Say whether the birds got any medicine first."
        : medAny && !medicine.length
          ? "Tap + on the medicine given, or type its name."
          : undefined,
    used:
      usedAny === null
        ? "Say whether you used anything else first."
        : usedAny && !body.supplies.length
          ? "Tap + on what you used, or go back and say No."
          : errors.supplies,
    weight:
      weighed === null
        ? "Say whether you weighed any birds first."
        : weighed && !weightKg.trim()
          ? "Type the average weight first."
          : errors.avgWeightGrams,
    notes: errors.notes,
  };

  const reset = () => {
    setPeriod(null);
    setNormal(null);
    setDeaths(0);
    setSick(0);
    setCulls(0);
    setEggTrays(0);
    setEggsLoose(0);
    setCracked(0);
    setOpened(0);
    setStartLevel(null);
    setLevel(null);
    setNotes("");
    setGiven({});
    setVials({});
    setMedAny(null);
    setMedQty({});
    setMedPart({});
    setMedOther("");
    setUsedAny(null);
    setUsedQty({});
    setUsedPart({});
    setWeighed(null);
    setWeightKg("");
    setFailure(null);
    setDone(null);
    setRequestId(newRequestId());
    setMore(false);
    setAt(firstStep);
  };

  const save = async () => {
    const [field] = Object.keys(errors) as (keyof LogInput)[];
    if (field) {
      setFailure({ status: 400, code: "invalid_log", message: errors[field]!, field });
      go(STEP_OF[field] ?? "check");
      return;
    }
    setBusy(true);
    setFailure(null);
    // This batch's day already waiting on this phone: saving changes that one, never a second.
    const waiting = waitingLogFor(waitingLogs, batch!.id, period?.from ?? today, period?.to ?? null);
    try {
      const sent = await sendOrKeep<LogView>(
        LOGS,
        { ...body, vaccines: [...vaccines, ...medicine] },
        {
          requestId: waiting?.requestId ?? requestId,
          label: `${batch!.code}, ${period?.to ? spanLabel(period.from, period.to) : day(period?.from ?? today)}`,
          // A batch placed on this phone with no signal goes first; the log waits behind it.
          after: [queuedOf(batch) && { requestId: queuedOf(batch)!, field: "batchId" }],
        },
      );
      if (!sent.queued) {
        setSavedHere((s) => [sent.result, ...s]);
        router.refresh();
      }
      // No signal: kept on the phone, sent when there is one (the header counts it).
      setDone({ summary, offline: sent.queued, requestId: waiting?.requestId ?? requestId });
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      const step = problem.field ? STEP_OF[problem.field as keyof LogInput] : undefined;
      if (step) go(step);
    } finally {
      setBusy(false);
    }
  };

  // Steps answered by tapping a choice go on by themselves; the rest have a Next button.
  const choosing =
    ["batch", "period", "normal"].includes(at) ||
    (at === "medicine" && medAny !== true) ||
    (at === "used" && usedAny !== true) ||
    (at === "weight" && weighed !== true);
  const next = () => {
    setTried(true);
    const stop = blocker[at];
    if (stop) return;
    setFailure(null);
    go(steps[index + 1]);
  };
  return { blocker, reset, save, choosing, next };
}

export type SimpleLogModel = SimpleLogState & SimpleLogPlan & ReturnType<typeof simpleLogActions>;
