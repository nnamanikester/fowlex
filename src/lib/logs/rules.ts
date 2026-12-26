/**
 * Daily log rules, shared by the phone form and the server. Browser-safe. Dates are Lagos days.
 */
import { addDays, isISODate } from "@/lib/dates";

/** Broiler feed phases, offered as suggestions. */
export const FEED_TYPES = ["Pre-starter", "Starter", "Grower", "Finisher"];
/** Nigerian feed comes in 25 kg bags. */
export const BAG_KG = 25;

/** How feed was counted: weighed in kg, or by bags opened and how full the open bag is. */
export const FEED_SOURCES = ["kg", "bags"] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];
/** Which screen wrote the log: the simple one for the farm hands, or the detailed one. */
export const ENTRIES = ["simple", "detailed"] as const;
export type Entry = (typeof ENTRIES)[number];
/**
 * How full the open bag is, judged by eye in sixteenths: each quarter of the bag in four, for a
 * day's small use. 0 is empty, 1 is full.
 */
export const BAG_STEP = 1 / 16;
export const BAG_LEVELS = Array.from({ length: 17 }, (_, i) => i / 16);
const GLYPHS: Record<number, string> = { 2: "⅛", 4: "¼", 6: "⅜", 8: "½", 10: "⅝", 12: "¾", 14: "⅞" };
/** A part of a bag in plain fractions: "⅜", "3/16", "¾". Empty for none. */
export function bagPart(part: number) {
  const sixteenths = Math.round(part * 16) % 16;
  return sixteenths ? (GLYPHS[sixteenths] ?? `${sixteenths}/16`) : "";
}
/*
 * Bags as people say them: to the nearest quarter, never sixteenths ("about 13¾ bags", "half a
 * bag", "a full bag"), with "about" when it isn't exactly that. Only the words round: the number
 * stored stays as precise as the bag levels make it.
 */
const QUARTERS = ["", "¼", "½", "¾"];
const quarterOf = (n: number) => Math.round(n * 4);
const exactQuarter = (n: number) => Math.abs(n * 4 - quarterOf(n)) < 1e-9;
const about = (n: number, words: string) => (exactQuarter(n) ? words : `about ${words}`);
/** A part of a bag (under one) in words: "¼", "half", "about ¾", "a little"; empty for none. */
export function bagPartWords(part: number) {
  if (part <= 0) return "";
  const q = quarterOf(part);
  if (q === 0) return "a little";
  if (q >= 4) return "nearly a full bag";
  return about(part, q === 2 ? "half" : QUARTERS[q]);
}
/** How many bags, in words: "a full bag", "half a bag", "¼ bag", "about 13¾ bags"; `none` for nothing. */
export function bagWords(n: number, none = "No feed") {
  if (n <= 0) return none;
  const q = quarterOf(n);
  if (q === 0) return "a little, under ¼ bag";
  const whole = Math.floor(q / 4);
  const part = QUARTERS[q % 4];
  const words =
    q === 4
      ? "a full bag"
      : !whole
        ? q === 2
          ? "half a bag"
          : `${part} bag`
        : `${whole}${part} bag${q > 4 ? "s" : ""}`;
  return about(n, words);
}
/** How full the open bag is, in words: "Empty", "About ¼ left", "Half left", "Nearly full", "Full". */
export function bagLevelLabel(level: number) {
  if (level <= 0) return "Empty";
  if (level >= 1) return "Full";
  const q = quarterOf(level);
  if (q === 0) return "Nearly empty";
  if (q === 4) return "Nearly full";
  const part = q === 2 ? "half" : QUARTERS[q];
  return exactQuarter(level) ? `${part.replace(/^h/, "H")} left` : `About ${part} left`;
}
const isLevel = (v: unknown): v is number =>
  typeof v === "number" && v >= 0 && v <= 1 && Number.isInteger(Math.round(v * 16 * 1e6) / 1e6);

/** Bags eaten: what was left in the open bag before, plus the bags opened, less what's left now. */
export const bagsUsed = ({ before, opened, after }: { before: number; opened: number; after: number }) =>
  before + opened - after;
/** The kg those bags held, to one decimal. */
export const kgFromBags = (used: number, bagKg: number) => Math.round(used * bagKg * 10) / 10;
/** Where a batch's open bag stood after a log counted by bags. */
export type BagMark = { batchId: string; date: string; endDate: string | null; bagLeft: number };
/**
 * How full the open bag was when a log starting on `date` begins: where the batch's last log
 * counted by bags left it. Null when nothing before says, so the phone asks.
 */
export function levelBefore(marks: BagMark[], batchId: string, date: string): number | null {
  let best: BagMark | null = null;
  for (const m of marks)
    if (
      m.batchId === batchId &&
      (m.endDate ?? m.date) < date &&
      (!best || (m.endDate ?? m.date) > (best.endDate ?? best.date))
    )
      best = m;
  return best ? best.bagLeft : null;
}

/** "2¼ bags", "½ bag", "1 3/16 bags", "No feed": to the nearest sixteenth of a bag. */
export function bagCount(n: number, none = "No feed") {
  const sixteenths = Math.round(n * 16);
  if (sixteenths <= 0) return none;
  const whole = Math.floor(sixteenths / 16);
  const part = bagPart((sixteenths % 16) / 16);
  // A glyph sits on the number (2¼); a slash fraction needs a space (2 3/16).
  const amount = !whole ? part : !part ? String(whole) : part.includes("/") ? `${whole} ${part}` : `${whole}${part}`;
  return `${amount} bag${sixteenths > 16 ? "s" : ""}`;
}

export type LogInput = {
  batchId: string;
  /** The day it's for, or the first day of the week or month it covers. */
  date: string;
  /** The last day it covers, for a week or a month; null for one day. */
  endDate: string | null;
  deaths: number;
  /** Birds that fell sick: they're still alive, so they don't come off the count. */
  sick: number;
  culls: number;
  /** A breeder flock's cocks that died (deaths count the hens); 0 for any other flock. */
  cockDeaths: number;
  /** The feed used, in kg: typed, or worked out from bags when `feedSource` is "bags". */
  feedKg: number;
  feedSource: FeedSource;
  /** Bags opened in the period, when feed is counted by bags. */
  feedBags: number | null;
  /** How full the open bag was at the start, and is now (0 to 1 in quarters), when counted by bags. */
  bagLeftBefore: number | null;
  bagLeft: number | null;
  feedType: string;
  /** The feed item the kg came out of, so stock goes down; null when not tracked. */
  feedItemId: string | null;
  waterLitres: number | null;
  avgWeightGrams: number | null;
  notes: string;
  /** Other things used from stock (drugs, disinfectant, litter, fuel…), each charged to the batch like feed. */
  supplies: Supply[];
  /** Layers: the eggs collected; null for broilers, or a day nobody counted. */
  eggs: Eggs | null;
  entry: Entry;
};

/** Eggs are counted out in trays (crates) of 30. */
export const TRAY = 30;
export const EGG_SIZES = ["small", "medium", "large", "jumbo"] as const;
export type EggSize = (typeof EGG_SIZES)[number];
export const EGG_SIZE_LABELS: Record<EggSize, string> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
  jumbo: "Jumbo",
};
/** A day's eggs, all in single eggs: collected (cracked ones too), cracked, and good ones graded by size. */
export type Eggs = { collected: number; cracked: number; sizes: Record<EggSize, number> | null };
/** "12 trays and 10 eggs", "1 tray", "25 eggs". */
export function trays(eggs: number) {
  const full = Math.floor(eggs / TRAY);
  const loose = eggs % TRAY;
  const t = full ? `${full.toLocaleString("en-NG")} tray${full === 1 ? "" : "s"}` : "";
  const e = loose ? `${loose} egg${loose === 1 ? "" : "s"}` : "";
  return t && e ? `${t} and ${e}` : t || e || "0 eggs";
}

/** A stock item used, in its own unit (3 sachets, 2 litres, 4 bags). */
export type Supply = { itemId: string; quantity: number };
export const MAX_SUPPLIES = 20;
/**
 * What a log can take from stock besides feed: the counted kinds and small equipment. Drugs and
 * vaccines are given to a batch through its health record (Phase 14), so the dose and the days
 * before the birds can go for meat are kept; eggs and chicks come and go on their own.
 */
export const SUPPLY_CATEGORIES = ["litter", "disinfectant", "fuel", "packaging", "equipment", "other"] as const;

/** How long a log covers: one day, or a week or a month logged together. */
export const SPANS = ["day", "week", "month"] as const;
export type Span = (typeof SPANS)[number];
export const SPAN_LABELS: Record<Span, string> = { day: "A day", week: "A week", month: "A month" };
/** The longest a log may cover. */
export const MAX_SPAN_DAYS = 31;

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Days from `from` to `to`, both counted. */
export const spanDays = (from: string, to: string | null) =>
  to ? Math.round((utc(to) - utc(from)) / 86_400_000) + 1 : 1;

/**
 * The weeks or months to choose from, most recent first: finished calendar weeks (Monday to
 * Sunday) and months, starting with last week or last month, cut to the batch's first day. The
 * week or month still going isn't offered: its days are logged one by one, or once it's over.
 */
export function spanChoices(span: Exclude<Span, "day">, today: string, placedOn: string, count = 4) {
  const out: { from: string; to: string; label: string }[] = [];
  const weekday = (new Date(utc(today)).getUTCDay() + 6) % 7; // Monday is 0.
  for (let i = 1; i <= count; i++) {
    let from: string;
    let to: string;
    if (span === "week") {
      from = addDays(today, -weekday - 7 * i);
      to = addDays(from, 6);
    } else {
      const [y, m] = today.split("-").map(Number);
      const first = new Date(Date.UTC(y, m - 1 - i, 1));
      from = first.toISOString().slice(0, 10);
      to = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    }
    if (to < placedOn) break;
    const label =
      span === "week"
        ? i === 1
          ? "Last week"
          : `Week of ${shortDay(from)}`
        : i === 1
          ? "Last month"
          : monthName(from);
    out.push({ from: from < placedOn ? placedOn : from, to, label });
  }
  return out;
}
const shortDay = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(utc(d)));
const monthName = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(utc(d)));
/** "23 Nov" for a day, "23 to 29 Nov" for a span. */
export const spanLabel = (from: string, to: string | null) =>
  !to || to === from ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;

/** The feed a batch of this age usually eats: starter for three weeks, finisher after. */
export const suggestedFeed = (ageDays: number) =>
  ageDays <= 10 ? "Pre-starter" : ageDays <= 21 ? "Starter" : ageDays <= 28 ? "Grower" : "Finisher";

/** "3.5 bags" for 87.5 kg. */
export const bags = (kg: number) => `${Math.round((kg / BAG_KG) * 10) / 10} bag${kg === BAG_KG ? "" : "s"}`;

const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const amount = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

/**
 * Field → message. `context` is what the server knows: the batch's placement day, today, and how
 * many birds (and a breeder flock's cocks) were alive before this log, so a log can't remove more
 * than there are.
 */
export function validateLog(
  input: Partial<Record<keyof LogInput, unknown>>,
  context: {
    today: string;
    placedOn?: string;
    aliveBefore?: number;
    layer?: boolean;
    breeder?: boolean;
    cocksBefore?: number;
  },
) {
  const errors: Partial<Record<keyof LogInput, string>> = {};
  if (typeof input.batchId !== "string" || !input.batchId) errors.batchId = "Choose the batch.";

  const date = input.date;
  if (typeof date !== "string" || !isISODate(date)) errors.date = "Choose the day.";
  else if (date > context.today) errors.date = "Log today or an earlier day, not the future.";
  else if (context.placedOn && date < context.placedOn) errors.date = `This batch was placed on ${context.placedOn}.`;
  const end = input.endDate;
  if (end !== null && end !== undefined && !errors.date) {
    if (typeof end !== "string" || !isISODate(end) || end < (date as string))
      errors.endDate = "Choose the last day it covers.";
    else if (end > context.today) errors.endDate = "It can cover up to today, not the future.";
    else if (spanDays(date as string, end) > MAX_SPAN_DAYS)
      errors.endDate = `A log covers ${MAX_SPAN_DAYS} days at most.`;
  }

  for (const field of ["deaths", "culls"] as const)
    if (!count(input[field])) errors[field] = "Enter 0 or more, as a whole number.";
  // Logs from before sick birds were counted (one waiting on a phone, say) have none.
  const sick = input.sick ?? 0;
  if (!count(sick)) errors.sick = "Enter 0 or more, as a whole number.";
  const cockDeaths = input.cockDeaths ?? 0;
  if (!count(cockDeaths)) errors.cockDeaths = "Enter 0 or more, as a whole number.";
  else if (cockDeaths > 0 && context.breeder === false) errors.cockDeaths = "Cocks are logged for breeder flocks only.";
  else if (context.cocksBefore !== undefined && cockDeaths > context.cocksBefore)
    errors.cockDeaths = `Only ${context.cocksBefore.toLocaleString("en-NG")} cocks were left.`;

  if (input.feedSource === "bags") {
    if (!count(input.feedBags) || (input.feedBags as number) > 1000)
      errors.feedBags = "Enter the bags opened, 0 or more.";
    if (!isLevel(input.bagLeftBefore)) errors.bagLeftBefore = "Say how full the open bag was to start with.";
    if (!isLevel(input.bagLeft)) errors.bagLeft = "Say how full the open bag is now.";
    else if (
      !errors.feedBags &&
      !errors.bagLeftBefore &&
      bagsUsed({
        before: input.bagLeftBefore as number,
        opened: input.feedBags as number,
        after: input.bagLeft as number,
      }) < 0
    )
      errors.bagLeft = "That's more than was in the bag before. Did someone add feed? Check the bags opened.";
  } else if (input.feedSource !== "kg" && input.feedSource !== undefined)
    errors.feedSource = "Choose how the feed was counted.";
  else if (!amount(input.feedKg, 100_000)) errors.feedKg = "Enter the feed used in kg (0 if none).";
  else if (Math.round((input.feedKg as number) * 10) !== (input.feedKg as number) * 10)
    errors.feedKg = "Use one decimal place at most.";
  if (typeof input.feedType !== "string" || input.feedType.length > 40) errors.feedType = "Use at most 40 characters.";
  const item = input.feedItemId;
  if (item !== null && item !== undefined && (typeof item !== "string" || !/^[a-f\d]{24}$/i.test(item)))
    errors.feedItemId = "Choose a feed from your stock.";
  if (input.waterLitres !== null && input.waterLitres !== undefined && !amount(input.waterLitres, 1_000_000))
    errors.waterLitres = "Enter litres, or leave it empty.";
  const weight = input.avgWeightGrams;
  if (weight !== null && weight !== undefined && (!count(weight) || weight < 20 || weight > 8000))
    errors.avgWeightGrams = "Enter the average weight in grams (20 to 8,000), or leave it empty.";
  if (typeof input.notes !== "string" || input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  if (input.entry !== undefined && !(ENTRIES as readonly unknown[]).includes(input.entry))
    errors.entry = "Choose the simple or the detailed log.";
  const supplies = input.supplies ?? [];
  if (!Array.isArray(supplies) || supplies.length > MAX_SUPPLIES)
    errors.supplies = `At most ${MAX_SUPPLIES} things used.`;
  else {
    const seen = new Set<string>();
    for (const raw of supplies as Partial<Supply>[]) {
      const ok =
        typeof raw?.itemId === "string" &&
        /^[a-f\d]{24}$/i.test(raw.itemId) &&
        amount(raw.quantity, 1_000_000) &&
        (raw.quantity as number) > 0;
      if (!ok) errors.supplies = "Choose each thing used and how much.";
      else if (seen.has(raw.itemId!)) errors.supplies = "Each thing once: add up the amounts.";
      else seen.add(raw.itemId!);
      if (errors.supplies) break;
    }
  }

  const eggs = input.eggs as Partial<Eggs> | null | undefined;
  if (eggs !== null && eggs !== undefined) {
    if (context.layer === false) errors.eggs = "Eggs are logged for layer batches only.";
    else if (typeof eggs !== "object" || !count(eggs.collected) || eggs.collected > 10_000_000)
      errors.eggs = "Enter the eggs collected, as a whole number.";
    else if (!count(eggs.cracked) || eggs.cracked > eggs.collected)
      errors.eggs = "Cracked eggs can't be more than those collected.";
    else if (eggs.sizes !== null && eggs.sizes !== undefined) {
      const sizes = EGG_SIZES.map((k) => (eggs.sizes as Record<string, unknown>)[k]);
      if (!sizes.every(count)) errors.eggs = "Enter each size as a whole number, or 0.";
      else if ((sizes as number[]).reduce((a, b) => a + b, 0) > eggs.collected - eggs.cracked)
        errors.eggs = "The sizes add up to more than the good eggs.";
    }
  }

  const alive = context.aliveBefore;
  const removed = [input.deaths, input.culls].every(count) ? (input.deaths as number) + (input.culls as number) : 0;
  if (alive !== undefined && removed > alive && !errors.deaths)
    errors.deaths = `Only ${alive.toLocaleString("en-NG")} birds were left; deaths and culls add up to ${removed.toLocaleString("en-NG")}.`;
  // Sick birds are among the living: no more than are left after this log's deaths and culls.
  else if (alive !== undefined && count(sick) && sick > alive - removed && !errors.sick)
    errors.sick = `Only ${(alive - removed).toLocaleString("en-NG")} birds are left to fall sick.`;
  return errors;
}
