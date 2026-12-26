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

/** How far over the birds' intake a count's feed may go before the store check (Phase 14.5), percent. */
export const DEFAULT_CHECK_MARGIN = 30;
export const CHECK_MARGINS = [10, 20, 30, 50, 100] as const;
export const isCheckMargin = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 5 && v <= 200;

/**
 * The store check said plainly: "About 4 bags more feed went than the birds could eat this week.
 * Check the store." For charcoal: "About 2 bags of charcoal went with no chicks brooding to warm."
 */
export function checkWords(c: { kind: "feed" | "charcoal"; extra: number; unit: string; from: string; date: string }) {
  const amount = amountWords(c.extra, c.unit).replace(/^about /, "");
  const when = weekdayGap(c.from, c.date) <= 7 ? "this week" : "since the last count";
  return c.kind === "feed"
    ? `About ${amount} more feed went than the birds could eat ${when}. Check the store.`
    : `About ${amount} of charcoal went ${when} with no chicks brooding to warm. Check the store.`;
}
const weekdayGap = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
