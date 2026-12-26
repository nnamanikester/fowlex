// Safe for the browser: the order and the words of the health flows (docs/flows.md, Phase 15.4).
import { addDays } from "@/lib/dates";
import { dayWords, naira } from "@/lib/flows/words";
import { type HealthKind, type ScheduleItem } from "./rules";

export type HealthStep =
  "kind" | "dose" | "given" | "day" | "item" | "name" | "count" | "cost" | "paid" | "withdrawal" | "note" | "confirm";

/** A programme dose not in the plan: a vaccine given on its own. */
export const OTHER_VACCINE = "other";
/** Something not kept in the store, named by hand. */
export const NOT_IN_STORE = "none";

/** What's been answered so far that changes which questions come next. */
export type HealthPath = {
  /** Started from a due dose (the programme's Record), so what and which are known. */
  fromDose: boolean;
  kind: HealthKind | null;
  /** The programme dose chosen, `OTHER_VACCINE`, or null until asked. */
  doseKey: string | null;
  /** Given today, or on another day (a programme dose). */
  when: "today" | "other" | null;
  /** The store item chosen, `NOT_IN_STORE`, or null until asked. */
  itemId: string | null;
  /** The store has drugs (or vaccines) of the kind to choose from. */
  hasStock: boolean;
  /** The item's withdrawal period is on it, so it isn't asked. */
  knowsWithdrawal: boolean;
  /** The cost step has been answered (it decides whether "paid" is asked). */
  costAnswered: boolean;
  costKobo: number;
};

/**
 * The questions for the answers so far, and whether the path is settled (no answer still to come
 * adds or skips a step), so progress promises a total only then.
 */
export function healthOrder(p: HealthPath): { order: HealthStep[]; settled: boolean } {
  const start: HealthStep[] = p.fromDose ? [] : ["kind"];
  if (!p.kind) return { order: start, settled: false };
  const paid = (): { steps: HealthStep[]; settled: boolean } =>
    p.costAnswered ? { steps: p.costKobo > 0 ? ["paid"] : [], settled: true } : { steps: [], settled: false };

  if (p.kind === "vet-visit") {
    const after = paid();
    return { order: [...start, "cost", ...after.steps, "note", "confirm"], settled: after.settled };
  }

  // A dose in the programme: given? (and the day, if not today), then the sentence.
  if (p.kind === "vaccination" && (p.fromDose || (p.doseKey && p.doseKey !== OTHER_VACCINE))) {
    const order: HealthStep[] = [...start, ...(p.fromDose ? [] : (["dose"] as const)), "given"];
    if (!p.when) return { order, settled: false };
    return { order: [...order, ...(p.when === "other" ? (["day"] as const) : []), "confirm"], settled: true };
  }
  const head: HealthStep[] = [...start, ...(p.kind === "vaccination" ? (["dose"] as const) : [])];
  if (p.kind === "vaccination" && !p.doseKey) return { order: head, settled: false };

  // A drug (or a vaccine outside the programme): which one, how much, and its withdrawal days.
  const pick: HealthStep[] = p.hasStock ? ["item"] : [];
  const chosen = p.hasStock ? p.itemId : NOT_IN_STORE;
  if (!chosen) return { order: [...head, ...pick], settled: false };
  const asksWithdrawal = p.kind === "medication" && (chosen === NOT_IN_STORE || !p.knowsWithdrawal);
  const tail: HealthStep[] = [...(asksWithdrawal ? (["withdrawal"] as const) : []), "confirm"];
  if (chosen !== NOT_IN_STORE) return { order: [...head, ...pick, "count", ...tail], settled: true };
  const after = paid();
  return { order: [...head, ...pick, "name", "cost", ...after.steps, ...tail], settled: after.settled };
}

/** "today", "yesterday", "on 20 Dec". */
export const onDay = (day: string, today: string) =>
  day === today ? "today" : day === addDays(today, -1) ? "yesterday" : `on ${dayWords(day, today)}`;

/** "is due today", "was due yesterday", "was due on 18 Dec", "is due tomorrow". */
export function dueWords(dueOn: string, today: string) {
  if (dueOn === today) return "is due today";
  if (dueOn > today) return dueOn === addDays(today, 1) ? "is due tomorrow" : `is due on ${dayWords(dueOn, today)}`;
  return `was due ${onDay(dueOn, today)}`;
}

/** "Gumboro (IBD) vaccine", but not "Gumboro booster vaccine" said twice over. */
export const vaccineName = (dose: Pick<ScheduleItem, "vaccine">) =>
  /vaccine/i.test(dose.vaccine) ? dose.vaccine : `${dose.vaccine} vaccine`;

/**
 * The days birds can't go for meat after a drug, said plainly. The record keeps the last day they
 * can't (`withdrawalEnds`); meat can go the day after.
 */
export function meatWords(date: string, withdrawalDays: number, today: string) {
  if (!(withdrawalDays > 0)) return null;
  const from = addDays(date, withdrawalDays + 1);
  return `No birds sold for meat for ${withdrawalDays} ${withdrawalDays === 1 ? "day" : "days"}: they can go for meat from ${dayWords(from, today)}.`;
}

/** The last answer among a batch's records, newest first: who usually gives the doses, and how. */
export const usualOf = <T>(events: T[], pick: (e: T) => string | null | undefined) =>
  events.map(pick).find((v): v is string => !!v && !!v.trim()) ?? null;

export type PaidHow = "cash" | "transfer" | "pos" | "later";
export const PAID_WORDS: Record<PaidHow, string> = {
  cash: "paid in cash",
  transfer: "paid by transfer",
  pos: "paid by POS",
  later: "still owed",
};

/** The one sentence a health flow ends on. */
export function healthSentence(
  a: {
    kind: HealthKind;
    batchCode: string;
    product: string;
    date: string;
    route: string;
    givenBy: string;
    /** From the store: how much, in words ("2 bottles"). */
    used: string | null;
    costKobo: number;
    paid: PaidHow | null;
    notes: string;
  },
  today: string,
) {
  const when = onDay(a.date, today);
  const by = a.givenBy.trim() ? `, by ${a.givenBy.trim()}` : "";
  const how = a.route ? `, in ${a.route.toLowerCase()}` : "";
  const cost = a.costKobo > 0 ? ` It cost ${naira(a.costKobo)}, ${a.paid ? PAID_WORDS[a.paid] : "paid"}.` : "";
  if (a.kind === "vet-visit") {
    const who = a.product.trim() ? ` (${a.product.trim()})` : "";
    const said = a.notes.trim().replace(/[^.!?]$/, (c) => `${c}.`);
    return `The vet${who} saw ${a.batchCode} ${when}${said ? ` and said: “${said}”` : "."}${cost}`;
  }
  const store = a.used
    ? ` ${a.used.replace(/^./, (c) => c.toUpperCase())} ${a.used.startsWith("1 ") ? "comes" : "come"} out of the store.`
    : "";
  return `${a.product} given to ${a.batchCode} ${when}${how}${by}.${store}${cost}`;
}
