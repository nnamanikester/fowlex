// Safe for the browser: the words guided flows say things in (docs/flows.md).
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";

/** Naira as people say it: "₦10,000", the kobo only when there are some ("₦1,234.50"). */
export const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/** A day as people say it: "20 Dec" this year, "20 Dec 2025" another. */
export const dayWords = (day: string, today: string) => {
  const full = formatRange({ from: day, to: day });
  return day.slice(0, 4) === today.slice(0, 4) ? full.replace(/ \d{4}$/, "") : full;
};

/** A code that never breaks across lines: "INV‑2026‑0006", its hyphens non-breaking. */
export const unbroken = (code: string) => code.replace(/-/g, "‑");

/** Kept on the phone with no signal, said plainly, never as if it had landed: "4 eggs set: saved on this phone. …" */
export const savedOnPhone = (what: string) => `${what}: saved on this phone. It sends by itself when you're online.`;
