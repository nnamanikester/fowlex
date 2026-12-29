import { addDays } from "@/lib/dates";

import { INCUBATION_DAYS, MAX_EGGS } from "./incubators";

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

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const id = (v: unknown) => typeof v === "string" && /^[a-f\d]{24}$/i.test(v);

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
