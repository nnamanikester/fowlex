/** Broiler feed phases, offered as suggestions. */
export const FEED_TYPES = ["Pre-starter", "Starter", "Grower", "Finisher"];
/** Nigerian feed comes in 25 kg bags. */
export const BAG_KG = 25;

/** How feed was counted: weighed in kg, or by bags opened and how full the open bag is. */
export const FEED_SOURCES = ["kg", "bags"] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];
/** Which screen wrote the log: the farm's day (Phase 20), or before it the simple or the detailed one. */
export const ENTRIES = ["farm", "simple", "detailed"] as const;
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
export const isLevel = (v: unknown): v is number =>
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
