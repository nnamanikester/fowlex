// Safe for the browser: no model or database imports here (the models import these, not the reverse).
import { addDays } from "@/lib/dates";
import { tidyName } from "@/lib/houses/rules";

/**
 * Hatchery rules: incubators, and the eggs set in them. Counts are eggs, money kobo, dates Lagos
 * days. A chicken egg hatches 21 days after it's set; on day 18 it moves to the hatcher.
 */
export const INCUBATION_DAYS = 21;
export const TRANSFER_DAY = 18;

/** A setter holds eggs for the first 18 days, a hatcher for the last three; many machines do both. */
export const INCUBATOR_ROLES = ["both", "setter", "hatcher"] as const;
export type IncubatorRole = (typeof INCUBATOR_ROLES)[number];
export const INCUBATOR_ROLE_LABELS: Record<IncubatorRole, string> = {
  both: "Sets and hatches",
  setter: "Setter (first 18 days)",
  hatcher: "Hatcher (last 3 days)",
};
export const INCUBATOR_STATUSES = ["active", "retired"] as const;
export type IncubatorStatus = (typeof INCUBATOR_STATUSES)[number];
export const INCUBATOR_STATUS_LABELS: Record<IncubatorStatus, string> = { active: "In use", retired: "Retired" };

export type IncubatorInput = {
  name: string;
  /** Eggs it holds. */
  capacity: number;
  role: IncubatorRole;
  /** The equipment it is, so it depreciates (bought through Spend money as an Incubator). */
  assetId: string | null;
  status: IncubatorStatus;
  notes: string;
};

export const MAX_EGGS = 1_000_000;

/** Field → message for anything wrong; empty when fine. */
export function validateIncubator(input: Partial<Record<keyof IncubatorInput, unknown>>) {
  const errors: Partial<Record<keyof IncubatorInput, string>> = {};
  const name = typeof input.name === "string" ? tidyName(input.name) : "";
  if (!name) errors.name = "Give it a name, like Incubator 1.";
  else if (name.length > 40) errors.name = "Use at most 40 characters.";
  const capacity = input.capacity;
  if (typeof capacity !== "number" || !Number.isSafeInteger(capacity) || capacity < 1)
    errors.capacity = "Enter how many eggs it holds, as a whole number.";
  else if (capacity > MAX_EGGS) errors.capacity = `Use at most ${MAX_EGGS.toLocaleString("en-NG")} eggs.`;
  if (!INCUBATOR_ROLES.includes(input.role as IncubatorRole)) errors.role = "Choose what it does.";
  const asset = input.assetId;
  if (asset !== null && asset !== undefined && (typeof asset !== "string" || !/^[a-f\d]{24}$/i.test(asset)))
    errors.assetId = "Choose the equipment again.";
  if (!INCUBATOR_STATUSES.includes(input.status as IncubatorStatus)) errors.status = "Choose in use or retired.";
  if (typeof input.notes !== "string") errors.notes = "Enter text.";
  else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  return errors;
}

/** Eggs in an incubator, from the day they're set until they hatch (or are taken out). */
export type EggSpell = { eggs: number; setOn: string; outOn: string | null };

/** The day a setting hatches: 21 days after it's set. */
export const hatchDayOf = (setOn: string) => addDays(setOn, INCUBATION_DAYS);

/**
 * A setting's egg-days from `from` to `to`: its eggs times each day they were in an incubator,
 * from the day they were set to the day before they came out (hatch day if still in). Costs for
 * running the incubators are shared out by these, the way the farm's are by bird-days.
 */
export function eggDays(spell: EggSpell, from: string, to: string) {
  const start = spell.setOn > from ? spell.setOn : from;
  const out = spell.outOn ?? hatchDayOf(spell.setOn);
  const last = addDays(out, -1);
  const end = last < to ? last : to;
  if (start > end) return 0;
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
  return days * spell.eggs;
}
