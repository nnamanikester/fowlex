import { addDays } from "@/lib/dates";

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
