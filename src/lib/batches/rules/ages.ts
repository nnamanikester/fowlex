import { BATCH_STATUSES, type BatchInput } from "./kinds";

const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((toUTC(to) - toUTC(from)) / 86_400_000);

/** The birds' age in days on `on`: Day 0 is placement day (plus any age they arrived with). Negative before placement. */
export const ageOn = (b: Pick<BatchInput, "placedOn" | "ageAtPlacementDays">, on: string) =>
  daysBetween(b.placedOn, on) + b.ageAtPlacementDays;

/** "Day 24 · Week 4": week 1 is days 0–6. */
export function formatAge(days: number) {
  return `Day ${days} · Week ${Math.floor(days / 7) + 1}`;
}

export type Phase = "planned" | "active" | "selling" | "closed";

/**
 * Where a batch is: booked (chicks not yet in the house) until they're picked up, or until its
 * placement day for one placed ahead; then as its status says.
 */
export function phaseOf(
  b: { status: (typeof BATCH_STATUSES)[number]; placedOn: string; pickedUp?: boolean },
  today: string,
): Phase {
  if (b.status === "closed") return "closed";
  if (b.pickedUp === false || b.placedOn > today) return "planned";
  return b.status;
}

export const PHASE_LABELS: Record<Phase, string> = {
  planned: "Booked",
  active: "Growing",
  selling: "Selling",
  closed: "Closed",
};
