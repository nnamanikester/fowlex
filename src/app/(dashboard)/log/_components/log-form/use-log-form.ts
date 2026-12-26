"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { ageOn } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import type { HealthView } from "@/lib/health/service";
import { useLogOutbox } from "@/lib/logs/outbox";
import { quantity, type Unit } from "@/lib/inventory/rules";
import {
  BAG_KG,
  type BagMark,
  bagsUsed,
  kgFromBags,
  levelBefore,
  type Span,
  spanChoices,
  spanDays,
} from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";
import type { Paged } from "@/lib/paging";
import { useWorkspace } from "@/lib/workspace";

import { type Given } from "./health-given";
import { blank, feedFor, fromLog, newRequestId } from "./helpers";
import { type FeedStock, type SupplyStock, type Values } from "./types";

export type LogFormProps = {
  /** Where each batch's open bag stood after its logs counted by bags. */
  marks?: BagMark[];
  /** Everything else in stock a log can use (not feed, not chicks). */
  stock?: SupplyStock[];
  batches: BatchView[];
  recent: LogView[];
  health?: HealthView[];
  /** Feed items in stock; when there are any, the log takes its feed from one. */
  feeds?: FeedStock[];
  today: string;
};

/** The detailed log's state: the batch, the days, the values typed, the day's log loaded from the server. */
export function useLogForm({ batches, recent, health = [], feeds = [], stock = [], marks = [], today }: LogFormProps) {
  const router = useRouter();
  const { batch: chosen } = useWorkspace();
  const asked = useSearchParams().get("batch");
  // The batch asked for in the link, else the one chosen in the sidebar, else the first.
  const [batchId, setBatchId] = React.useState(
    () =>
      batches.find((b) => b.id === asked)?.id ?? batches.find((b) => b.id === chosen?.id)?.id ?? batches[0]?.id ?? "",
  );
  // Another batch chosen in the sidebar while here: the log is for it now.
  const [lastAsked, setLastAsked] = React.useState(asked);
  if (asked !== lastAsked) {
    setLastAsked(asked);
    if (asked && batches.some((b) => b.id === asked)) setBatchId(asked);
  }
  const [date, setDate] = React.useState(today);
  // A day, or a week or month logged together (counted from the farm's notebook, say).
  const [span, setSpan] = React.useState<Span>("day");
  const [endDate, setEndDate] = React.useState<string | null>(null);
  // Doses ticked as given on this log, with the vaccine taken from stock if one is chosen.
  const [vaccines, setVaccines] = React.useState<Record<string, { itemId: string; quantity: string }>>({});
  // Any other vaccine or medicine given, typed by name.
  const [others, setOthers] = React.useState<Given[]>([]);
  const [fetched, setFetched] = React.useState<LogView[]>([]);
  const [saved, setSaved] = React.useState<LogView[]>([]);
  const [requestId, setRequestId] = React.useState(newRequestId);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [submitted, setSubmitted] = React.useState(false);

  const outbox = useLogOutbox({
    onSent: (n) => {
      toast.success(
        n === 1 ? "The log saved on this phone has been sent." : `${n} logs saved on this phone have been sent.`,
      );
      router.refresh();
    },
  });

  const batch = batches.find((b) => b.id === batchId);
  const known = [...saved, ...fetched, ...recent];
  const existing = known.find(
    // Compared by last day: a "week" that is only today so far is saved as a day.
    (l) => l.batchId === batchId && l.date === date && (l.endDate ?? l.date) === (span === "day" ? date : endDate),
  );
  // A day inside a week or month already logged: that log is where its numbers are.
  const covering = known.find(
    (l) => l.batchId === batchId && l.endDate && l.date <= date && l.endDate >= date && l !== existing,
  );
  const choices = batch && span !== "day" ? spanChoices(span, today, batch.placedOn) : [];
  const pickSpan = (next: Span) => {
    setSpan(next);
    if (next === "day") {
      setEndDate(null);
      setDate(today);
    } else if (batch) {
      const [first] = spanChoices(next, today, batch.placedOn);
      setDate(first?.from ?? today);
      setEndDate(first?.to ?? today);
    }
  };
  const days = span === "day" ? 1 : spanDays(date, endDate);
  const over = days > 1 ? ` (all ${days} days)` : "";
  const age = batch ? ageOn(batch, date) : 0;
  const feedLeft = (id: string | null) => {
    const item = feeds.find((f) => f.id === id);
    return item ? `${quantity(item.onHand, item.unit as Unit)} left` : undefined;
  };

  // A new log goes on counting feed the way the last one did: by bags, from where it left the bag.
  // The page's marks, and any log saved or loaded here since, so the next one knows at once.
  const allMarks = [
    ...marks,
    ...known.flatMap((l) =>
      l.feedSource === "bags" && l.bagLeft !== null
        ? [{ batchId: l.batchId, date: l.date, endDate: l.endDate, bagLeft: l.bagLeft }]
        : [],
    ),
  ];
  const before = levelBefore(allMarks, batchId, date);
  // Feed counted in the store isn't logged (Phase 14): only feeds logged every day are offered, and
  // with feed in the store but none logged, the log has no feed (a log from before keeps its own).
  const logFeeds = feeds.filter((f) => f.logDaily);
  const feedCounted = feeds.length > 0 && !logFeeds.length;
  const fresh = (): Values =>
    feedCounted
      ? { ...blank(feedFor(age, [])), feedKg: 0 }
      : {
          ...blank(feedFor(age, logFeeds)),
          ...(before !== null && { feedSource: "bags", feedBags: 0, bagLeftBefore: before, bagLeft: null }),
        };
  const [values, setValues] = React.useState<Values>(() => (existing ? fromLog(existing) : fresh()));
  const feedItem = feeds.find((f) => f.id === values.feedItemId);
  // Counted by bags: the bags eaten, and the kg they held (the item's bag size, else 25 kg).
  const bagKg = feedItem?.unit === "bag" && feedItem.unitKg ? feedItem.unitKg : BAG_KG;
  const bagUse =
    values.feedSource === "bags" && values.bagLeft !== null && values.bagLeftBefore !== null
      ? bagsUsed({ before: values.bagLeftBefore, opened: values.feedBags ?? 0, after: values.bagLeft })
      : null;
  const feedKg =
    values.feedSource === "bags" ? (bagUse !== null && bagUse >= 0 ? kgFromBags(bagUse, bagKg) : 0) : values.feedKg;
  // A new log taking more feed than the store has: it was bought and not recorded, so it would cost nothing.
  const overStock =
    !existing &&
    !!feedItem?.unitKg &&
    Number.isFinite(feedKg) &&
    feedKg > Math.max(0, feedItem.onHand) * feedItem.unitKg + 1e-9;
  // Switching batch or day loads that day's log, or a blank one: reset while rendering.
  // A new log also starts again if where the bag stood comes in late (the page refreshing).
  const key = `${batchId}|${date}|${endDate}|${existing?.id ?? ""}|${existing?.version ?? ""}|${existing ? "" : before}`;
  const [shownKey, setShownKey] = React.useState(key);
  if (key !== shownKey) {
    setShownKey(key);
    setValues(existing ? fromLog(existing) : fresh());
    setVaccines({});
    setOthers([]);
    setFailure(null);
    setSubmitted(false);
  }

  // A day further back than yesterday isn't in the page: ask the server for it.
  // The server's answer for one batch, day and attempt; until it comes, that day is "loading".
  const [dayAttempt, setDayAttempt] = React.useState(0);
  const [dayAnswer, setDayAnswer] = React.useState<{ key: string; ok: boolean } | null>(null);
  const dayKey = `${batchId}|${date}|${dayAttempt}`;
  const needsDay = !!batchId && date < addDays(today, -1);
  React.useEffect(() => {
    if (!needsDay) return;
    let live = true;
    apiRequest<Paged<LogView>>(`/api/logs?batchId=${batchId}&date=${date}`, "GET").then(
      ({ rows: logs }) => {
        if (!live) return;
        setFetched((f) => [...logs, ...f]);
        setDayAnswer({ key: dayKey, ok: true });
      },
      () => live && setDayAnswer({ key: dayKey, ok: false }),
    );
    return () => {
      live = false;
    };
  }, [needsDay, batchId, date, dayKey]);
  const dayState = !needsDay ? null : dayAnswer?.key !== dayKey ? "loading" : dayAnswer.ok ? null : "failed";
  return {
    batches,
    recent,
    health,
    feeds,
    stock,
    marks,
    today,
    router,
    chosen,
    asked,
    batchId,
    setBatchId,
    lastAsked,
    setLastAsked,
    date,
    setDate,
    span,
    setSpan,
    endDate,
    setEndDate,
    vaccines,
    setVaccines,
    others,
    setOthers,
    fetched,
    setFetched,
    saved,
    setSaved,
    requestId,
    setRequestId,
    busy,
    setBusy,
    failure,
    setFailure,
    submitted,
    setSubmitted,
    outbox,
    batch,
    known,
    existing,
    covering,
    choices,
    pickSpan,
    days,
    over,
    age,
    feedLeft,
    allMarks,
    before,
    logFeeds,
    feedCounted,
    fresh,
    values,
    setValues,
    feedItem,
    bagKg,
    bagUse,
    feedKg,
    overStock,
    key,
    shownKey,
    setShownKey,
    dayAttempt,
    setDayAttempt,
    dayAnswer,
    setDayAnswer,
    dayKey,
    needsDay,
    dayState,
  };
}

export type LogFormState = ReturnType<typeof useLogForm>;
