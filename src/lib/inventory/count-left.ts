// Safe for the browser: the words of the count (Phase 14.2), shared by the screen and the server.
import { amountWords } from "./flow";

/** The weekdays a farm can choose for its weekly count reminder, Sunday first (its default). */
export const COUNT_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const DEFAULT_COUNT_DAY = 0;
export const isCountDay = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 6;

/** Part of a bag, as people judge it by eye: none, a quarter, a half, three quarters. */
export const PARTS = [0, 0.25, 0.5, 0.75] as const;
const PART_WORDS: Record<number, string> = { 0.25: "¼", 0.5: "½", 0.75: "¾" };
/** "¼", "½", "¾"; empty for none. */
export const partWords = (part: number) => PART_WORDS[part] ?? "";

/**
 * What a count says, in one sentence: "Starter feed: 3½ bags left. Charcoal: 1½ bags left.
 * Virkon S: 6 litres left." Empty when nothing's counted.
 */
export function countSentence(lines: { name: string; unit: string; left: number }[]) {
  return lines.map((l) => `${l.name}: ${l.left === 0 ? "none" : amountWords(l.left, l.unit)} left.`).join(" ");
}

/** The weekday (0 Sunday) of a "yyyy-mm-dd" day. */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
