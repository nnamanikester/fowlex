// Safe for the browser: data only.

/** "HH:MM" → minutes after midnight, or null when it isn't a time. */
export function minutesOf(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The time of day at `now` in `timeZone`, as minutes after midnight. */
export function minutesIn(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

/**
 * Whether `now` falls in the quiet hours from `from` to `to` (each "HH:MM", read in `timeZone`). They
 * may run past midnight (21:00 to 06:00); the same time for both means none; a bad time, none.
 */
export function inQuietHours(now: Date, timeZone: string, from: string, to: string) {
  const a = minutesOf(from);
  const b = minutesOf(to);
  if (a === null || b === null || a === b) return false;
  const t = minutesIn(now, timeZone);
  return a < b ? t >= a && t < b : t >= a || t < b;
}
