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

/** Eggs kept longer than this before setting rarely hatch. */
export const MAX_EGG_AGE_DAYS = 14;

/** Eggs from a breeder flock's day, set in an incubator to hatch. */
export type SettingInput = {
  /** The breeder flock that laid them. */
  flockId: string;
  incubatorId: string;
  /** The day they were collected (its daily log has them), and the day they went in. */
  collectedOn: string;
  setOn: string;
  eggs: number;
  notes: string;
};

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const id = (v: unknown) => typeof v === "string" && /^[a-f\d]{24}$/i.test(v);

/** Field → message for anything wrong with a setting; empty when fine. */
export function validateSetting(input: Partial<Record<keyof SettingInput, unknown>>, today: string) {
  const errors: Partial<Record<keyof SettingInput, string>> = {};
  if (!id(input.flockId)) errors.flockId = "Choose the breeder flock that laid them.";
  if (!id(input.incubatorId)) errors.incubatorId = "Choose the incubator.";
  const { setOn, collectedOn } = input;
  if (!isDay(setOn)) errors.setOn = "Choose the day they're set.";
  else if (setOn > today) errors.setOn = "Set them today or an earlier day, not the future.";
  else if (setOn < addDays(today, -INCUBATION_DAYS)) errors.setOn = "Use a day within the last three weeks.";
  if (!isDay(collectedOn)) errors.collectedOn = "Choose the day they were collected.";
  else if (isDay(setOn) && collectedOn > setOn) errors.collectedOn = "They're collected before they're set.";
  else if (isDay(setOn) && collectedOn < addDays(setOn, -MAX_EGG_AGE_DAYS))
    errors.collectedOn = `Eggs kept more than ${MAX_EGG_AGE_DAYS} days rarely hatch. Set fresher ones.`;
  const eggs = input.eggs;
  if (typeof eggs !== "number" || !Number.isSafeInteger(eggs) || eggs < 1)
    errors.eggs = "Enter how many eggs, as a whole number.";
  else if (eggs > MAX_EGGS) errors.eggs = `Use at most ${MAX_EGGS.toLocaleString("en-NG")} eggs.`;
  if (typeof input.notes !== "string") errors.notes = "Enter text.";
  else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  return errors;
}

/** How far through incubation a setting is: day 0 when set, hatching on day 21. */
export function incubationDay(setOn: string, today: string) {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${setOn}T00:00:00Z`)) / 86_400_000);
}

/** In the incubators until hatch day is recorded. */
export const SETTING_STATUSES = ["incubating", "hatched"] as const;
export type SettingStatus = (typeof SETTING_STATUSES)[number];
