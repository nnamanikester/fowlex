"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, CloudOff, House } from "lucide-react";
import { toast } from "sonner";

import { type FeedStock, type SupplyStock } from "./log-form";
import { Field } from "@/components/auth";
import { InstallBanner } from "@/components/install/install-banner";
import { NotifyNudge } from "@/components/notify/notify-nudge";
import { Choice, Count, FlowProgress, FlowStep, MoreDetail, Question } from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { EmptyState, Panel } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { BagLevel } from "@/components/ui/bag-level";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { ageOn } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { addDays, formatRange } from "@/lib/dates";
import { needsAttention, vaccinationPlan, vaccineFor } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { askedInLog, type Category, quantity, type Unit } from "@/lib/inventory/rules";
import { useLogOutbox } from "@/lib/logs/outbox";
import {
  BAG_KG,
  type BagMark,
  bagPartWords,
  bagWords,
  bagsUsed,
  type Eggs,
  kgFromBags,
  type LogInput,
  levelBefore,
  MAX_SPAN_DAYS,
  spanChoices,
  spanDays,
  spanLabel,
  suggestedFeed,
  TRAY,
  trays,
  validateLog,
} from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";
import { useWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import { decimalText } from "@/lib/numbers";

/** A log already on the farm: which days of which batch it covers. */
export type Logged = { batchId: string; date: string; endDate: string | null };
type Period = { key: "today" | "week" | "month" | "missed"; label: string; from: string; to: string | null };
type Step =
  | "batch"
  | "period"
  | "normal"
  | "counts"
  | "eggs"
  | "feed"
  | "vaccines"
  | "medicine"
  | "used"
  | "weight"
  | "notes"
  | "check";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (v: number) => v.toLocaleString("en-NG");

/** Which step asks for a field, so a refused save goes back to it. */
const STEP_OF: Partial<Record<keyof LogInput, Step>> = {
  batchId: "batch",
  date: "period",
  endDate: "period",
  deaths: "counts",
  sick: "counts",
  culls: "counts",
  eggs: "eggs",
  feedBags: "feed",
  bagLeftBefore: "feed",
  bagLeft: "feed",
  feedItemId: "feed",
  supplies: "used",
  avgWeightGrams: "weight",
  notes: "notes",
};

/**
 * The daily log for farm hands: one question a screen, big buttons, nothing to measure. Which
 * house, for today, last week, last month or the days not logged yet, was everything normal, how
 * many fell sick or died, the bags of feed opened and how full the open bag is, the vaccines that
 * were due, anything else used from the store, a weight if they weighed, then a check in plain
 * words before it's saved. The same log as the detailed screen, so reports don't care which wrote it.
 */
export function SimpleLog({
  batches,
  logged,
  marks,
  feeds,
  health = [],
  stock = [],
  today,
}: {
  batches: BatchView[];
  logged: Logged[];
  marks: BagMark[];
  feeds: FeedStock[];
  /** Health records, so the vaccines already given aren't asked about. */
  health?: HealthView[];
  /** What else the store holds that a log can use (not feed, not chicks). */
  stock?: SupplyStock[];
  today: string;
}) {
  const router = useRouter();
  const { batch: chosen } = useWorkspace();
  const first = batches.find((b) => b.id === chosen?.id) ?? (batches.length === 1 ? batches[0] : undefined);
  const [batchId, setBatchId] = React.useState(first?.id ?? "");
  const [period, setPeriod] = React.useState<Period | null>(null);
  const [normal, setNormal] = React.useState<boolean | null>(null);
  const [deaths, setDeaths] = React.useState(0);
  const [sick, setSick] = React.useState(0);
  const [culls, setCulls] = React.useState(0);
  const [eggTrays, setEggTrays] = React.useState(0);
  const [eggsLoose, setEggsLoose] = React.useState(0);
  const [cracked, setCracked] = React.useState(0);
  const [opened, setOpened] = React.useState(0);
  const [startLevel, setStartLevel] = React.useState<number | null>(null);
  const [level, setLevel] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  // Each vaccine due: given or not, as answered.
  const [given, setGiven] = React.useState<Record<string, boolean>>({});
  // How many vials (or bottles) of each given: one unless they say more.
  const [vials, setVials] = React.useState<Record<string, number>>({});
  // Medicine given (drugs or vitamins), from the store or typed by name.
  const [medAny, setMedAny] = React.useState<boolean | null>(null);
  const [medQty, setMedQty] = React.useState<Record<string, number>>({});
  const [medPart, setMedPart] = React.useState<Record<string, number>>({});
  const [medOther, setMedOther] = React.useState("");
  const [usedAny, setUsedAny] = React.useState<boolean | null>(null);
  const [usedQty, setUsedQty] = React.useState<Record<string, number>>({});
  // For things kept in bags: how much of another bag was used, besides the full bags.
  const [usedPart, setUsedPart] = React.useState<Record<string, number>>({});
  const [weighed, setWeighed] = React.useState<boolean | null>(null);
  const [weightKg, setWeightKg] = React.useState("");
  // Asked first, so nobody logs the wrong batch (the one chosen in the sidebar is ticked); with one
  // batch growing, it's that one.
  const firstStep: Step = batches.length > 1 ? "batch" : "period";
  const [at, setAt] = React.useState<Step>(firstStep);
  // Medicine, other things used, a weight and a note: asked when something happened, or when asked for.
  const [more, setMore] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ summary: string[]; offline: boolean } | null>(null);
  const [requestId, setRequestId] = React.useState(newRequestId);
  // Logs saved here since the page loaded, so the next one knows them at once.
  const [savedHere, setSavedHere] = React.useState<LogView[]>([]);
  const flows = useFlows();
  const outbox = useLogOutbox({
    onSent: (count) => {
      toast.success(count === 1 ? "The log saved on this phone has been sent." : `${count} saved logs have been sent.`);
      router.refresh();
    },
  });

  if (!batches.length)
    return (
      <Panel>
        <EmptyState
          icon={<CircleCheck />}
          title="No birds to log"
          description="Logs are kept for batches that are growing or selling. Once chicks are placed, they show here."
          // Chicks that came today go in from here (adding a house on the way when there's none), and
          // the log carries on with them.
          action={
            flows.can("batch") ? (
              <Button size="sm" onClick={() => flows.open("batch", { prefill: { mode: "place" } })}>
                <House /> Chicks go in
              </Button>
            ) : undefined
          }
        />
      </Panel>
    );

  const batch = batches.find((b) => b.id === batchId);
  const known: Logged[] = [...logged, ...savedHere];
  const allMarks: BagMark[] = [
    ...marks,
    ...savedHere.flatMap((l) =>
      l.bagLeft !== null ? [{ batchId: l.batchId, date: l.date, endDate: l.endDate, bagLeft: l.bagLeft }] : [],
    ),
  ];
  const covers = (id: string, from: string, to: string | null) =>
    known.some((l) => l.batchId === id && l.date <= (to ?? from) && (l.endDate ?? l.date) >= from);

  // The days since the batch's last log, up to yesterday: the ones nobody logged (31 at most).
  const missed = (b: BatchView, week?: { from: string; to: string }, month?: { from: string; to: string }) => {
    const ends = known.filter((l) => l.batchId === b.id).map((l) => l.endDate ?? l.date);
    const last = ends.length ? ends.reduce((a, c) => (c > a ? c : a)) : null;
    const to = addDays(today, -1);
    let from = last ? addDays(last, 1) : b.placedOn;
    if (from > to) return null;
    if (spanDays(from, to) > MAX_SPAN_DAYS) from = addDays(to, -(MAX_SPAN_DAYS - 1));
    // Already offered as last week or last month.
    if ([week, month].some((p) => p && p.from === from && p.to === to)) return null;
    return from === to
      ? {
          key: "missed" as const,
          label: from === to && to === addDays(today, -1) ? "Yesterday" : day(from),
          from,
          to: null,
        }
      : { key: "missed" as const, label: "Days not logged yet", from, to };
  };

  // The days not logged yet, today, last week and last month, each with why it can't be chosen when it can't.
  const periods = (b: BatchView) => {
    const week = spanChoices("week", today, b.placedOn)[0];
    const month = spanChoices("month", today, b.placedOn)[0];
    const gap = missed(b, week, month);
    const out: { period: Period | null; label: string; detail: string; reason?: string }[] = [
      ...(gap
        ? [
            {
              period: gap,
              label: gap.label,
              detail: gap.to ? `${spanLabel(gap.from, gap.to)}, ${spanDays(gap.from, gap.to)} days` : day(gap.from),
            },
          ]
        : []),
      {
        period: { key: "today", label: "Today", from: today, to: null },
        label: "Today",
        detail: day(today),
        reason: covers(b.id, today, null) ? "Today is already logged." : undefined,
      },
      {
        period: week ? { key: "week", label: "Last week", from: week.from, to: week.to } : null,
        label: "Last week",
        detail: week ? spanLabel(week.from, week.to) : "Not a full week yet",
        reason: !week
          ? `${b.code} hasn't had a full week yet.`
          : covers(b.id, week.from, week.to)
            ? "Some of last week is already logged. Log the other days one at a time, or use “Change a day, or log more detail” below."
            : undefined,
      },
      {
        period: month ? { key: "month", label: "Last month", from: month.from, to: month.to } : null,
        label: "Last month",
        detail: month ? spanLabel(month.from, month.to) : "Not a full month yet",
        reason: !month
          ? `${b.code} hasn't had a full month yet.`
          : covers(b.id, month.from, month.to)
            ? "Some of last month is already logged. Log the other days one at a time, or use “Change a day, or log more detail” below."
            : undefined,
      },
    ];
    return out;
  };

  const layer = batch?.type === "layer";
  // The vaccines due by the end of the period, not yet on the batch's health record.
  const due = batch
    ? needsAttention(
        vaccinationPlan(
          batch,
          new Map(health.filter((e) => e.batchId === batch.id && e.scheduleKey).map((e) => [e.scheduleKey!, e.date])),
          period?.to ?? period?.from ?? today,
        ),
      )
    : [];
  // Vaccines are asked about from the schedule and drugs on their own (they keep birds from sale
  // for a while): the rest of the store is "anything else used".
  // Feed, litter, fuel and the rest are counted in the store and shared across the batches (Phase
  // 14): the log asks only for what the farm logs every day, and small equipment as before.
  const usable = stock.filter((i) => askedInLog({ category: i.category as Category, logDaily: i.logDaily }));
  const medicines = stock.filter((i) => i.category === "medication");
  // Feed too: asked when a feed is logged every day, or when the store keeps none (so it isn't counted).
  const logFeeds = feeds.filter((f) => f.logDaily);
  const asksFeed = !feeds.length || logFeeds.length > 0;
  // All fine: only what's due (eggs, feed, vaccines), then the check; the rest when something happened.
  const extras = normal === false || more;
  const steps: Step[] = [
    ...(batches.length > 1 ? (["batch"] as const) : []),
    "period",
    "normal",
    ...(normal === false ? (["counts"] as const) : []),
    ...(layer ? (["eggs"] as const) : []),
    ...(asksFeed ? (["feed"] as const) : []),
    ...(due.length ? (["vaccines"] as const) : []),
    ...(extras ? (["medicine", ...(usable.length ? (["used"] as const) : []), "weight", "notes"] as const) : []),
    "check",
  ];
  const index = steps.indexOf(at);
  const go = (step: Step) => {
    setTried(false);
    setAt(step);
    window.scrollTo?.({ top: 0 });
  };
  const back = () => index > 0 && go(steps[index - 1]);

  // Where the open bag stood when this log starts: the last bag log, else asked.
  const before = batch && period ? levelBefore(allMarks, batch.id, period.from) : null;
  const start = before ?? startLevel;
  const age = batch ? ageOn(batch, period?.from ?? today) : 0;
  const feed = (() => {
    const type = suggestedFeed(age);
    return logFeeds.find((f) => f.name.toLowerCase().includes(type.toLowerCase())) ?? logFeeds[0] ?? null;
  })();
  const bagKg = feed?.unit === "bag" && feed.unitKg ? feed.unitKg : BAG_KG;
  const used = start !== null && level !== null ? bagsUsed({ before: start, opened, after: level }) : null;
  const eggs: Eggs | null = layer ? { collected: eggTrays * TRAY + eggsLoose, cracked, sizes: null } : null;
  const alive = batch?.liveBirds ?? 0;

  const body = {
    batchId,
    date: period?.from ?? today,
    endDate: period?.to ?? null,
    deaths: normal ? 0 : deaths,
    sick: normal ? 0 : sick,
    culls: normal ? 0 : culls,
    cockDeaths: 0,
    // Feed counted in the store isn't logged: none here, and it's shared from the counts.
    ...(asksFeed
      ? { feedSource: "bags" as const, feedBags: opened, bagLeftBefore: start, bagLeft: level }
      : { feedSource: "kg" as const, feedBags: null, bagLeftBefore: null, bagLeft: null }),
    feedKg: 0,
    feedItemId: feed?.id ?? null,
    feedType: feed?.name ?? suggestedFeed(age),
    waterLitres: null,
    avgWeightGrams: weighed && weightKg.trim() ? Math.round(Number(weightKg) * 1000) : null,
    notes: notes.trim(),
    supplies: usedAny ? taken(usable, usedQty, usedPart).map((t) => ({ itemId: t.item.id, quantity: t.quantity })) : [],
    eggs,
    entry: "simple" as const,
  };
  const errors = validateLog(body, { today, placedOn: batch?.placedOn, aliveBefore: alive, layer });
  const when = !period
    ? ""
    : period.key === "today"
      ? "today"
      : period.key === "missed"
        ? period.to
          ? "on those days"
          : period.label === "Yesterday"
            ? "yesterday"
            : `on ${period.label}`
        : period.label.toLowerCase();
  // Each comes off stock: the farm's vaccine for the dose, or (with none) one the server makes for it.
  const vaccines = due
    .filter((d) => given[d.key])
    .map((d) => ({ scheduleKey: d.key, itemId: vaccineFor(stock, d)?.id ?? null, quantity: vials[d.key] ?? 1 }));
  const unitOf = (d: (typeof due)[number]) => vaccineFor(stock, d)?.unit ?? "vial";
  // Drugs given go on the health record too, so the days birds can't go for meat are kept.
  const givenMeds = medAny ? taken(medicines, medQty, medPart) : [];
  const typedMed = medAny ? medOther.trim() : "";
  const medicine = [
    ...givenMeds.map((t) => ({ product: t.item.name, kind: "medication", itemId: t.item.id, quantity: t.quantity })),
    ...(typedMed ? [{ product: typedMed, kind: "medication", itemId: null, quantity: 1 }] : []),
  ];
  // The last day birds can't be sold for meat: the end of the period plus the longest withdrawal.
  const withdrawal = Math.max(0, ...givenMeds.map((t) => t.item.withdrawalDays ?? 0));
  const meatFrom = withdrawal ? addDays(period?.to ?? period?.from ?? today, withdrawal) : null;
  const usedLines = usedAny ? taken(usable, usedQty, usedPart).map((t) => amountOf(t.item, t.quantity)) : [];

  // What it says before it's saved, in plain words.
  const summary = [
    `${batch?.code ?? ""} (${batch?.houseName ?? ""}), ${!period ? "" : period.key === "today" ? "today" : period.key === "missed" && !period.to ? when : `${period.key === "missed" ? "the days not logged" : period.label.toLowerCase()}, ${spanLabel(period.from, period.to)}`}`,
    normal
      ? "All fine: nobody sick, nobody died."
      : `${n(sick)} fell sick, ${n(deaths)} died${culls ? `, ${n(culls)} culled` : ""}.`,
    ...(eggs ? [`${trays(eggs.collected)} collected${eggs.cracked ? `, ${n(eggs.cracked)} cracked` : ""}.`] : []),
    used !== null && used >= 0
      ? `${bagWords(used).replace(/^./, (c) => c.toUpperCase())} of feed (${n(kgFromBags(used, bagKg))} kg).`
      : "",
    ...due
      .filter((d) => d.key in given)
      .map((d) =>
        given[d.key]
          ? `${d.vaccine}: given, ${quantity(vials[d.key] ?? 1, unitOf(d) as Unit)}.`
          : `${d.vaccine}: not given.`,
      ),
    ...(medicine.length
      ? [
          `Medicine: ${[...givenMeds.map((t) => amountOf(t.item, t.quantity)), ...(typedMed ? [typedMed] : [])].join(", ")}.`,
        ]
      : []),
    ...(meatFrom ? [`No birds sold for meat until after ${day(meatFrom)}.`] : []),
    ...(usedLines.filter(Boolean).length ? [`Also used: ${usedLines.filter(Boolean).join(", ")}.`] : []),
    ...(body.avgWeightGrams ? [`Average weight ${n(body.avgWeightGrams / 1000)} kg.`] : []),
    ...(notes.trim() ? [`Note: ${notes.trim()}`] : []),
  ].filter(Boolean);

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
    try {
      const log = await apiRequest<LogView>("/api/logs", "POST", {
        ...body,
        vaccines: [...vaccines, ...medicine],
        requestId,
      });
      setSavedHere((s) => [log, ...s]);
      setDone({ summary, offline: false });
      router.refresh();
    } catch (e) {
      const problem = asProblem(e);
      if (problem.status === 0) {
        // No signal: kept on the phone, sent when there is one.
        outbox.enqueue({
          requestId,
          body: { ...body, vaccines: [...vaccines, ...medicine] },
          label: `${batch!.code}, ${period?.to ? spanLabel(period.from, period.to) : day(period?.from ?? today)}`,
          savedAt: new Date().toISOString(),
        });
        setDone({ summary, offline: true });
      } else {
        setFailure(problem);
        const step = problem.field ? STEP_OF[problem.field as keyof LogInput] : undefined;
        if (step) go(step);
      }
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="mx-auto max-w-md space-y-6 py-6 text-center">
        <span
          className={cn(
            "mx-auto grid size-20 place-items-center rounded-full",
            done.offline ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
          )}
        >
          {done.offline ? (
            <CloudOff className="size-10" aria-hidden />
          ) : (
            <CircleCheck className="size-10" aria-hidden />
          )}
        </span>
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-fg-heading">
            {done.offline ? "Saved on this phone" : "Saved"}
          </h2>
          {done.offline && <p className="text-fg-muted">There&apos;s no signal. It sends by itself when there is.</p>}
        </div>
        <ul className="space-y-1 text-left text-lg text-fg">
          {done.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <Button size="lg" fullWidth onClick={reset}>
          {batches.length > 1 ? "Log another batch" : "Log again"}
        </Button>
        {/* The calm moment to suggest the home screen and reminders: the day's log is in. */}
        {!done.offline && <NotifyNudge />}
        <InstallBanner placement="after-log" />
      </div>
    );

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

  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      {outbox.queued.length > 0 && (
        <p
          role="status"
          className="flex items-center gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
        >
          <CloudOff className="size-5 shrink-0 text-warning-fg" aria-hidden />
          {outbox.queued.length === 1 ? "1 log is" : `${outbox.queued.length} logs are`} waiting on this phone for a
          signal.
        </p>
      )}

      <FlowProgress index={index} count={normal === null ? null : steps.length} />

      <FlowStep id={at} order={steps}>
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

        {at === "normal" && (
          <Question title={`Was everything normal ${when}?`} hint="No birds sick, none died.">
            <div className="grid gap-3">
              <Choice
                selected={normal === true}
                tone="success"
                onSelect={() => {
                  setNormal(true);
                  // The next question all fine: eggs, the feed if it's logged, the vaccines due, else the check.
                  go(layer ? "eggs" : asksFeed ? "feed" : due.length ? "vaccines" : "check");
                }}
                title="Yes, all fine"
                icon={<CircleCheck aria-hidden />}
              />
              <Choice
                selected={normal === false}
                tone="warning"
                onSelect={() => {
                  setNormal(false);
                  go("counts");
                }}
                title="No, something happened"
                detail="Some birds fell sick or died"
                icon={<CircleAlert aria-hidden />}
              />
            </div>
          </Question>
        )}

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

        {at === "eggs" && (
          <Question title="How many eggs were collected?" hint={`A tray holds ${TRAY}.`}>
            <div className="space-y-6">
              <Count id="eggTrays" label="Full trays" unit="Tray" value={eggTrays} onChange={setEggTrays} />
              <Count
                id="eggsLoose"
                label="Loose eggs"
                unit="Loose egg"
                value={eggsLoose}
                max={TRAY - 1}
                onChange={setEggsLoose}
              />
              <Count
                id="cracked"
                label="Cracked eggs"
                unit="Cracked egg"
                value={cracked}
                onChange={setCracked}
                invalid={tried && !!errors.eggs}
              />
              <p className="text-lg font-semibold text-fg" aria-live="polite">
                {trays(eggTrays * TRAY + eggsLoose)} collected
              </p>
            </div>
          </Question>
        )}

        {at === "feed" && (
          <Question title="Feed" hint={feed ? `${feed.name}, ${bagKg} kg a bag` : `${bagKg} kg a bag`}>
            <div className="space-y-8">
              <Count id="feedBags" label={`New bags opened ${when}`} unit="Bag" value={opened} onChange={setOpened} />
              {before === null && (
                <Field id="bagLeftBefore" label="How full was the open bag when you started?">
                  {(a11y) => (
                    <BagLevel
                      id={a11y.id}
                      label="How full was the open bag when you started?"
                      value={startLevel}
                      onChange={setStartLevel}
                      invalid={tried && startLevel === null}
                      describedBy={a11y["aria-describedby"]}
                    />
                  )}
                </Field>
              )}
              <Field id="bagLeft" label="How much is left in the open bag now?">
                {(a11y) => (
                  <BagLevel
                    id={a11y.id}
                    label="How much is left in the open bag now?"
                    value={level}
                    onChange={setLevel}
                    invalid={tried && (level === null || !!errors.bagLeft)}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
              {used !== null && used >= 0 && (
                <p className="text-center text-lg font-semibold text-fg" aria-live="polite">
                  Eaten: {bagWords(used)}
                </p>
              )}
            </div>
          </Question>
        )}

        {at === "vaccines" && (
          <Question title="Vaccines that were due" hint="Say whether each was given.">
            <div className="space-y-6">
              {due.map((d) => (
                <fieldset key={d.key} className="min-w-0 space-y-3">
                  <legend className="text-lg font-semibold text-fg">
                    {d.vaccine}, due {day(d.dueOn)}. Was it given?
                  </legend>
                  <div className="grid grid-cols-2 gap-3">
                    <Choice
                      selected={given[d.key] === true}
                      tone="success"
                      onSelect={() => setGiven((g) => ({ ...g, [d.key]: true }))}
                      title="Yes"
                      label={`${d.vaccine}: given`}
                    />
                    <Choice
                      selected={given[d.key] === false}
                      onSelect={() => setGiven((g) => ({ ...g, [d.key]: false }))}
                      title="No"
                      label={`${d.vaccine}: not given`}
                    />
                  </div>
                  {given[d.key] && (
                    <Count
                      id={`vials-${d.key}`}
                      label={`How many ${unitOf(d)}s of ${d.vaccine}?`}
                      unit={unitOf(d)}
                      hint={(() => {
                        const item = vaccineFor(stock, d);
                        return item ? `${quantity(item.onHand, item.unit as Unit)} in the store` : "None in the store";
                      })()}
                      value={vials[d.key] ?? 1}
                      onChange={(v) => setVials((x) => ({ ...x, [d.key]: Math.max(1, v) }))}
                    />
                  )}
                </fieldset>
              ))}
            </div>
          </Question>
        )}

        {at === "medicine" && (
          <Question
            title="Did the birds get any medicine?"
            hint={
              !normal && sick > 0
                ? `${n(sick)} fell sick. Drugs or vitamins, in the water, the feed or by hand.`
                : "Drugs or vitamins, in the water, the feed or by hand."
            }
          >
            {medAny !== true ? (
              <div className="grid gap-3">
                <Choice
                  selected={medAny === false}
                  onSelect={() => {
                    setMedAny(false);
                    go(usable.length ? "used" : "weight");
                  }}
                  title="No"
                />
                <Choice selected={false} onSelect={() => setMedAny(true)} title="Yes" />
              </div>
            ) : (
              <div className="space-y-6">
                <StoreCounts items={medicines} qty={medQty} onQty={setMedQty} part={medPart} onPart={setMedPart} />
                <Field
                  id="medOther"
                  label={medicines.length ? "Something not in the store?" : "Which medicine?"}
                  hint="Its name, as on the packet"
                >
                  {(a11y) => (
                    <Input
                      {...a11y}
                      className="text-lg"
                      maxLength={120}
                      value={medOther}
                      onChange={(e) => setMedOther(e.target.value)}
                    />
                  )}
                </Field>
                {meatFrom && (
                  <p
                    role="status"
                    className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base"
                  >
                    No birds sold for meat until after {day(meatFrom)}.
                  </p>
                )}
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    setMedAny(false);
                    setMedQty({});
                    setMedPart({});
                    setMedOther("");
                    go(usable.length ? "used" : "weight");
                  }}
                >
                  They didn&apos;t get any
                </Button>
              </div>
            )}
          </Question>
        )}

        {at === "used" && (
          <Question
            title="Did you use anything else from the store?"
            hint={`What you log every day: ${usable.map((i) => i.name).join(", ")}.`}
          >
            {usedAny !== true ? (
              <div className="grid gap-3">
                <Choice
                  selected={usedAny === false}
                  onSelect={() => {
                    setUsedAny(false);
                    go("weight");
                  }}
                  title="No"
                />
                <Choice
                  selected={false}
                  onSelect={() => setUsedAny(true)}
                  title="Yes"
                  disabledReason={usable.length ? undefined : "Nothing is in the store to use."}
                />
              </div>
            ) : (
              <div className="space-y-6">
                <StoreCounts items={usable} qty={usedQty} onQty={setUsedQty} part={usedPart} onPart={setUsedPart} />
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    setUsedAny(false);
                    setUsedQty({});
                    setUsedPart({});
                    go("weight");
                  }}
                >
                  I didn&apos;t use anything
                </Button>
              </div>
            )}
          </Question>
        )}

        {at === "weight" && (
          <Question title="Did you weigh any birds?" hint="Only if you weighed some. Most days, say No.">
            {weighed !== true ? (
              <div className="grid gap-3">
                <Choice
                  selected={weighed === false}
                  onSelect={() => {
                    setWeighed(false);
                    go("notes");
                  }}
                  title="No"
                />
                <Choice selected={false} onSelect={() => setWeighed(true)} title="Yes" />
              </div>
            ) : (
              <Field id="avgWeight" label="Their average weight in kg" hint="Weigh 10 or more, add up and divide.">
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    aria-invalid={(tried && !!blocker.weight) || undefined}
                    className="num h-16 text-center text-3xl font-semibold"
                    placeholder="1.8"
                    value={weightKg}
                    onChange={(e) => setWeightKg(decimalText(e.target.value))}
                  />
                )}
              </Field>
            )}
            {weighed === true && (
              <Button
                variant="ghost"
                fullWidth
                className="mt-4"
                onClick={() => {
                  setWeighed(false);
                  setWeightKg("");
                  go("notes");
                }}
              >
                I didn&apos;t weigh any
              </Button>
            )}
          </Question>
        )}

        {at === "notes" && (
          <Question title="Anything else to say?" hint="You can leave this empty.">
            <Field id="notes" label="Note">
              {(a11y) => (
                <Textarea
                  {...a11y}
                  rows={4}
                  maxLength={500}
                  className="text-lg"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              )}
            </Field>
          </Question>
        )}

        {at === "check" && (
          <Question title="Is this right?">
            <ul className="space-y-2 rounded-2xl border border-line bg-surface p-5 text-lg text-fg" data-confirm>
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {!extras && (
              <MoreDetail label="Medicine, something used, a weight or a note?">
                <p className="text-base text-fg-muted">Add them to this log before it&apos;s saved.</p>
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setMore(true);
                    go("medicine");
                  }}
                >
                  Add more to this log
                </Button>
              </MoreDetail>
            )}
          </Question>
        )}
      </FlowStep>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 space-y-2 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
        {tried && blocker[at] ? (
          <p
            role="alert"
            className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg"
          >
            {blocker[at]}
          </p>
        ) : (
          <ActionFeedback action={{ failure }} />
        )}
        <div className="flex gap-3">
          {index > 0 && (
            <Button size="lg" variant="secondary" onClick={back} disabled={busy} aria-label="Back">
              <ArrowLeft />
            </Button>
          )}
          {at === "check" ? (
            <Button size="lg" fullWidth loading={busy} onClick={() => void save()}>
              <CircleCheck /> Save
            </Button>
          ) : (
            !choosing && (
              <Button size="lg" fullWidth onClick={next}>
                Next <ArrowRight />
              </Button>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A counter for each thing in the store: things in bags as full bags plus part of another (on the
 * bag, like feed), anything else in its own unit, each with what's in the store.
 */
function StoreCounts({
  items,
  qty,
  onQty,
  part,
  onPart,
}: {
  items: SupplyStock[];
  qty: Record<string, number>;
  onQty: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  part: Record<string, number>;
  onPart: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}) {
  return (
    <>
      {items.map((item) =>
        item.unit === "bag" ? (
          // Bags: the full ones, then how much of another, judged on the bag like feed.
          <fieldset key={item.id} className="min-w-0 space-y-4">
            <legend className="text-lg font-semibold text-fg">{item.name}</legend>
            <Count
              id={`used-${item.id}`}
              label="Full bags used"
              unit="bag"
              hint={`${quantity(item.onHand, "bag")} in the store`}
              value={qty[item.id] ?? 0}
              onChange={(q) => onQty((u) => ({ ...u, [item.id]: q }))}
            />
            <Field id={`part-${item.id}`} label="And part of another bag?">
              {(a11y) => (
                <BagLevel
                  id={a11y.id}
                  label={`How much of another bag of ${item.name} was used?`}
                  value={part[item.id] ?? 0}
                  onChange={(p) => onPart((u) => ({ ...u, [item.id]: p }))}
                  describe={(p) => (p ? `${bagPartWords(p)} of a bag used` : "None of another bag")}
                  describedBy={a11y["aria-describedby"]}
                />
              )}
            </Field>
          </fieldset>
        ) : (
          <Count
            key={item.id}
            id={`used-${item.id}`}
            label={item.name}
            unit={item.unit}
            hint={`${quantity(item.onHand, item.unit as Unit)} in the store`}
            value={qty[item.id] ?? 0}
            onChange={(q) => onQty((u) => ({ ...u, [item.id]: q }))}
          />
        ),
      )}
    </>
  );
}

/** What was taken from each thing: full units, plus part of a bag for things in bags. */
const taken = (items: SupplyStock[], qty: Record<string, number>, part: Record<string, number>) =>
  items
    .map((i) => ({ item: i, quantity: (qty[i.id] ?? 0) + (i.unit === "bag" ? (part[i.id] ?? 0) : 0) }))
    .filter((t) => t.quantity > 0);
/** "2 sachets Amprolium", "1 3/16 bags Wood shavings". */
const amountOf = (item: SupplyStock, q: number) =>
  `${item.unit === "bag" ? bagWords(q, "") : quantity(q, item.unit as Unit)} ${item.name}`;
