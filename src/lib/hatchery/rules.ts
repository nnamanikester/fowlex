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

/** The days the work is due: candle on day 7 (to day 10), move to the hatcher on day 18, hatch on day 21. */
export const CANDLE_DAY = 7;
export const HATCHERY_TASKS = ["candle", "transfer", "hatch"] as const;
export type HatcheryTask = (typeof HATCHERY_TASKS)[number];
export const TASK_LABELS: Record<HatcheryTask, string> = {
  candle: "Candle",
  transfer: "Move to the hatcher",
  hatch: "Hatch day",
};

export type HatcheryEvent = {
  date: string;
  task: HatcheryTask;
  settingId: string;
  number: string;
  eggs: number;
  incubatorName: string;
};

/**
 * The work still to do on settings in the incubators, from `from` to `to`: each candling not yet
 * done, each move to the hatcher not yet made, and each hatch day. Soonest first.
 */
export function hatcheryEvents(
  settings: {
    id: string;
    number: string;
    status: SettingStatus;
    setOn: string;
    hatchOn: string;
    eggsIn: number;
    incubatorName: string;
    candling: unknown;
    transfer: unknown;
  }[],
  from: string,
  to: string,
): HatcheryEvent[] {
  const out: HatcheryEvent[] = [];
  for (const s of settings) {
    if (s.status !== "incubating") continue;
    const add = (task: HatcheryTask, date: string) => {
      if (date >= from && date <= to)
        out.push({ date, task, settingId: s.id, number: s.number, eggs: s.eggsIn, incubatorName: s.incubatorName });
    };
    if (!s.candling) add("candle", addDays(s.setOn, CANDLE_DAY));
    if (!s.transfer) add("transfer", addDays(s.setOn, TRANSFER_DAY));
    add("hatch", s.hatchOn);
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || HATCHERY_TASKS.indexOf(a.task) - HATCHERY_TASKS.indexOf(b.task),
  );
}

/**
 * A breeder flock's usual fertility and hatch of fertile eggs by its age in weeks: low as it comes
 * into lay, best at 28 to 35 weeks, then falling as it ages. A guide from breeder management
 * standards, read between its points.
 */
const STANDARD: [weeks: number, fertility: number, ofFertile: number][] = [
  [24, 85, 82],
  [28, 94, 90],
  [35, 96, 91],
  [45, 93, 88],
  [55, 90, 85],
  [65, 85, 80],
  [75, 80, 75],
];
export function breederStandard(weeks: number) {
  const first = STANDARD[0];
  const last = STANDARD[STANDARD.length - 1];
  if (weeks <= first[0]) return { fertility: first[1], ofFertile: first[2] };
  if (weeks >= last[0]) return { fertility: last[1], ofFertile: last[2] };
  const i = STANDARD.findIndex(([w]) => w >= weeks);
  const [w0, f0, h0] = STANDARD[i - 1];
  const [w1, f1, h1] = STANDARD[i];
  const t = (weeks - w0) / (w1 - w0);
  const at = (a: number, b: number) => Math.round((a + (b - a) * t) * 10) / 10;
  return { fertility: at(f0, f1), ofFertile: at(h0, h1) };
}
