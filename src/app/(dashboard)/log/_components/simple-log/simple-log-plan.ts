"use client";

import { ageOn } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { needsAttention, vaccinationPlan, vaccineFor } from "@/lib/health/rules";
import { askedInLog, type Category, quantity, type Unit } from "@/lib/inventory/rules";
import {
  BAG_KG,
  type BagMark,
  bagWords,
  bagsUsed,
  type Eggs,
  kgFromBags,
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

import { type Logged, type Period, type Step, amountOf, day, n, taken } from "./helpers";
import { type SimpleLogState } from "./use-simple-log";

/** What the answers come to: the batch, the days, the steps to ask, the feed, the vaccines due and the summary. */
export function simpleLogPlan(s: SimpleLogState) {
  const {
    batches,
    logged,
    marks,
    feeds,
    health,
    stock,
    today,
    batchId,
    period,
    normal,
    deaths,
    sick,
    culls,
    eggTrays,
    eggsLoose,
    cracked,
    opened,
    startLevel,
    level,
    notes,
    given,
    vials,
    medAny,
    medQty,
    medPart,
    medOther,
    usedAny,
    usedQty,
    usedPart,
    weighed,
    weightKg,
    at,
    setAt,
    more,
    setTried,
    savedHere,
  } = s;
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
      : `${[sick || !deaths ? `${n(sick)} fell sick` : "", `${n(deaths)} died`, culls ? `${n(culls)} culled` : ""].filter(Boolean).join(", ")}.`,
    ...(eggs ? [`${trays(eggs.collected)} collected${eggs.cracked ? `, ${n(eggs.cracked)} cracked` : ""}.`] : []),
    used !== null && used >= 0
      ? used === 0
        ? "No feed used."
        : `${bagWords(used).replace(/^./, (c) => c.toUpperCase())} of feed (${n(kgFromBags(used, bagKg))} kg).`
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

  return {
    batch,
    known,
    allMarks,
    covers,
    missed,
    periods,
    layer,
    due,
    usable,
    medicines,
    logFeeds,
    asksFeed,
    extras,
    steps,
    index,
    go,
    back,
    before,
    start,
    age,
    feed,
    bagKg,
    used,
    eggs,
    alive,
    body,
    errors,
    when,
    vaccines,
    unitOf,
    givenMeds,
    typedMed,
    medicine,
    withdrawal,
    meatFrom,
    usedLines,
    summary,
  };
}

export type SimpleLogPlan = ReturnType<typeof simpleLogPlan>;
