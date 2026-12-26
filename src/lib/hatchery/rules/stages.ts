import { id, incubationDay, isDay } from "./eggs";
import { INCUBATION_DAYS, TRANSFER_DAY } from "./incubators";

/** In the incubators until hatch day is recorded. */
export const SETTING_STATUSES = ["incubating", "hatched"] as const;
export type SettingStatus = (typeof SETTING_STATUSES)[number];

/** Clears (infertile eggs) taken out at candling: back into the egg stock to sell, or thrown away. */
export const CLEARS_TO = ["sold", "discarded"] as const;
export type ClearsTo = (typeof CLEARS_TO)[number];

/** The first candling, on day 7 to 10: clear eggs and early dead embryos come out. */
export type CandlingInput = { on: string; clear: number; earlyDead: number; clearsTo: ClearsTo };
/** The move to the hatcher on day 18, with a last candling: late dead come out. */
export type TransferInput = { on: string; lateDead: number; hatcherId: string | null };

/** Candling is done from day 5 (in case it comes early) to the day before hatch. */
export const CANDLING_FROM_DAY = 5;
/** Moving to the hatcher, from day 16 to the day before hatch. */
export const TRANSFER_FROM_DAY = 16;

const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Fertile eggs as a share of those set, to one decimal: 552 of 600 is 92%. */
export const fertility = (set: number, clear: number) =>
  set > 0 ? Math.round(((set - clear) / set) * 1000) / 10 : null;

/** Field → message for a candling of `eggs` set on `setOn`. */
export function validateCandling(
  input: Partial<Record<keyof CandlingInput, unknown>>,
  setting: { setOn: string; eggs: number },
  today: string,
) {
  const errors: Partial<Record<keyof CandlingInput, string>> = {};
  const on = input.on;
  if (!isDay(on)) errors.on = "Choose the day you candled.";
  else if (on > today) errors.on = "Candle today or an earlier day, not the future.";
  else if (incubationDay(setting.setOn, on) < CANDLING_FROM_DAY)
    errors.on = `Candle from day ${CANDLING_FROM_DAY}: before that, the embryos are too small to see.`;
  else if (incubationDay(setting.setOn, on) >= INCUBATION_DAYS) errors.on = "That's hatch day or after.";
  if (!count(input.clear)) errors.clear = "Enter the clear eggs, 0 if none.";
  if (!count(input.earlyDead)) errors.earlyDead = "Enter the early dead, 0 if none.";
  else if (count(input.clear) && input.clear + input.earlyDead > setting.eggs)
    errors.earlyDead = `Clear and dead add up to more than the ${setting.eggs.toLocaleString("en-NG")} eggs set.`;
  if (!CLEARS_TO.includes(input.clearsTo as ClearsTo)) errors.clearsTo = "Choose whether the clears are sold.";
  return errors;
}

/** Field → message for moving `eggsIn` eggs set on `setOn` to the hatcher. */
export function validateTransfer(
  input: Partial<Record<keyof TransferInput, unknown>>,
  setting: { setOn: string; eggsIn: number },
  today: string,
) {
  const errors: Partial<Record<keyof TransferInput, string>> = {};
  const on = input.on;
  if (!isDay(on)) errors.on = "Choose the day they moved.";
  else if (on > today) errors.on = "Use today or an earlier day, not the future.";
  else if (incubationDay(setting.setOn, on) < TRANSFER_FROM_DAY)
    errors.on = `Eggs move to the hatcher from day ${TRANSFER_FROM_DAY}, usually day ${TRANSFER_DAY}.`;
  else if (incubationDay(setting.setOn, on) >= INCUBATION_DAYS) errors.on = "That's hatch day or after.";
  if (!count(input.lateDead)) errors.lateDead = "Enter the late dead, 0 if none.";
  else if (input.lateDead > setting.eggsIn)
    errors.lateDead = `Only ${setting.eggsIn.toLocaleString("en-NG")} eggs are still in.`;
  const hatcher = input.hatcherId;
  if (hatcher !== null && hatcher !== undefined && !id(hatcher)) errors.hatcherId = "Choose the hatcher again.";
  return errors;
}

/** Good chicks go straight into a new batch in a house, or into stock as day-old chicks to sell. */
export const HATCH_DESTINATIONS = ["batch", "stock"] as const;
export type HatchDestination = (typeof HATCH_DESTINATIONS)[number];

/** Hatch day: chicks out, the weak or crippled culled, and eggs that never hatched (dead in shell). */
export type HatchInput = { on: string; hatched: number; culls: number; deadInShell: number };

/** Chicks can come a day or two early. */
export const HATCH_FROM_DAY = INCUBATION_DAYS - 2;

/** Field → message for a hatch of `eggsIn` eggs still in, set on `setOn`. */
export function validateHatch(
  input: Partial<Record<keyof HatchInput, unknown>>,
  setting: { setOn: string; eggsIn: number },
  today: string,
) {
  const errors: Partial<Record<keyof HatchInput, string>> = {};
  const on = input.on;
  if (!isDay(on)) errors.on = "Choose hatch day.";
  else if (on > today) errors.on = "Use today or an earlier day, not the future.";
  else if (incubationDay(setting.setOn, on) < HATCH_FROM_DAY)
    errors.on = `Chicks hatch from day ${HATCH_FROM_DAY}, usually day ${INCUBATION_DAYS}.`;
  const { hatched, culls, deadInShell } = input;
  if (!count(hatched)) errors.hatched = "Enter the chicks hatched, 0 if none.";
  else if (hatched > setting.eggsIn)
    errors.hatched = `Only ${setting.eggsIn.toLocaleString("en-NG")} eggs were still in.`;
  if (!count(culls)) errors.culls = "Enter the chicks culled, 0 if none.";
  else if (count(hatched) && culls > hatched) errors.culls = "There can't be more culls than chicks hatched.";
  if (!count(deadInShell)) errors.deadInShell = "Enter the dead in shell, 0 if none.";
  else if (count(hatched) && hatched + deadInShell > setting.eggsIn)
    errors.deadInShell = `Chicks and dead in shell add up to more than the ${setting.eggsIn.toLocaleString("en-NG")} eggs still in.`;
  return errors;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/**
 * How well a setting hatched: chicks over eggs set, and over fertile eggs (known once candled).
 * 497 hatched from 600 set with 552 fertile is 82.8% of set, 90.0% of fertile.
 */
export const hatchRates = (set: number, fertile: number | null, hatched: number) => ({
  ofSet: pct(hatched, set),
  ofFertile: fertile === null ? null : pct(hatched, fertile),
});

/** What each good chick cost: the eggs' value and the setting's share of running the hatchery. */
export const costPerChick = (eggValueKobo: number, hatcheryKobo: number, goodChicks: number) =>
  goodChicks > 0 ? Math.round((eggValueKobo + hatcheryKobo) / goodChicks) : null;
