import type { Outgoing } from "@/lib/offline/outbox";

/*
 * The daily log on the phone (docs/offline.md, "The daily log"): one log per batch per day. A
 * second log for a batch and day already waiting on this phone changes that one; one logged from
 * another phone comes back as a conflict that shows both, to keep one or add the birds and eggs.
 */
export const LOGS = "/api/logs";

/** The numbers a person compares: birds and eggs, and the feed. */
export type LogNumbers = {
  deaths: number;
  sick: number;
  culls: number;
  cockDeaths: number;
  feedKg: number;
  eggs: number | null;
};

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The log for this batch and these days that's waiting on this phone, if there is one. */
export function waitingLogFor(queued: Outgoing[], batchId: string, date: string, endDate: string | null = null) {
  return queued.find(
    (q) =>
      q.url === LOGS &&
      (q.method ?? "POST") === "POST" &&
      q.body.batchId === batchId &&
      q.body.date === date &&
      ((q.body.endDate as string | null | undefined) ?? null) === endDate,
  );
}

/** The numbers in a log's body (as sent, or as saved). */
export function numbersOf(body: Record<string, unknown>): LogNumbers {
  const eggs = body.eggs as { collected?: number } | null | undefined;
  return {
    deaths: count(body.deaths),
    sick: count(body.sick),
    culls: count(body.culls),
    cockDeaths: count(body.cockDeaths),
    feedKg: count(body.feedKg),
    eggs: eggs ? count(eggs.collected) : null,
  };
}

const kg = (n: number) => `${Number(n.toFixed(1)).toLocaleString("en-GB")} kg`;

/** "3 dead, 1 sick, 2 culled, 40 kg of feed, 120 eggs": what a log says, the empty parts left out. */
export function numbersWords(n: LogNumbers) {
  const parts = [
    `${n.deaths} dead`,
    n.cockDeaths ? `${n.cockDeaths} cock${n.cockDeaths === 1 ? "" : "s"} dead` : "",
    n.sick ? `${n.sick} sick` : "",
    n.culls ? `${n.culls} culled` : "",
    n.feedKg ? `${kg(n.feedKg)} of feed` : "",
    n.eggs !== null ? `${n.eggs} egg${n.eggs === 1 ? "" : "s"}` : "",
  ];
  return parts.filter(Boolean).join(", ");
}

/**
 * The saved log with this phone's birds and eggs added to it: its deaths, sick, culls and eggs go on
 * top; everything else (the feed, what was used, the notes) stays as saved.
 */
export function addedTo(saved: Record<string, unknown>, mine: Record<string, unknown>) {
  const a = numbersOf(saved);
  const b = numbersOf(mine);
  const savedEggs = saved.eggs as Record<string, unknown> | null | undefined;
  const mineEggs = mine.eggs as Record<string, unknown> | null | undefined;
  const eggs =
    savedEggs || mineEggs
      ? {
          ...(savedEggs ?? mineEggs),
          collected: count(savedEggs?.collected) + count(mineEggs?.collected),
          cracked: count(savedEggs?.cracked) + count(mineEggs?.cracked),
        }
      : null;
  return {
    ...saved,
    deaths: a.deaths + b.deaths,
    sick: a.sick + b.sick,
    culls: a.culls + b.culls,
    cockDeaths: a.cockDeaths + b.cockDeaths,
    eggs,
  };
}
