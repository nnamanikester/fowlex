import type { BadgeTone } from "@/components/ui/badge";
import { formatNaira } from "@/lib/money";

export const STATE: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
};

export const APPLIES: Record<string, string> = {
  both: "Monthly and yearly",
  monthly: "Monthly payments",
  yearly: "Yearly payments",
};

export const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/** "20 Dec 2026", in Lagos. */
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });

/** The deal in a few words: "20% off", "₦50,000 a period". */
export const terms = (d: { kind: string; value: number }) =>
  d.kind === "percent" ? `${d.value}% off` : `${naira(d.value)} a period`;

/** "From 1 Dec 2026 until changed", "20 Dec 2026 – 3 Jan 2027". */
export const dates = (d: { startsAt: string; endsAt: string | null; endedAt?: string | null }) =>
  d.endedAt
    ? `${day(d.startsAt)} – ended ${day(d.endedAt)}`
    : d.endsAt
      ? `${day(d.startsAt)} – ${day(d.endsAt)}`
      : `From ${day(d.startsAt)}, until changed`;

/** A day as the date input holds it (yyyy-mm-dd, Lagos). */
export const inputDay = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 3_600_000).toISOString().slice(0, 10) : "";

/** The input's day as the moment it starts in Lagos (midnight, UTC+1). */
export const fromInputDay = (v: string) => (v ? new Date(`${v}T00:00:00+01:00`).toISOString() : null);
