import { isISODate } from "@/lib/dates";

import { BAG_KG, ENTRIES, bagsUsed, isLevel } from "./bags";
import { EGG_SIZES, type Eggs } from "./eggs";
import { type LogInput } from "./input";
import { MAX_SPAN_DAYS, spanDays } from "./spans";
import { MAX_SUPPLIES, type Supply } from "./supplies";

/** The feed a batch of this age usually eats: starter for three weeks, finisher after. */
export const suggestedFeed = (ageDays: number) =>
  ageDays <= 10 ? "Pre-starter" : ageDays <= 21 ? "Starter" : ageDays <= 28 ? "Grower" : "Finisher";

/** "3.5 bags" for 87.5 kg. */
export const bags = (kg: number) => `${Math.round((kg / BAG_KG) * 10) / 10} bag${kg === BAG_KG ? "" : "s"}`;

const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const amount = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

/**
 * Field → message. `context` is what the server knows: the batch's placement day, today, and how
 * many birds (and a breeder flock's cocks) were alive before this log, so a log can't remove more
 * than there are.
 */
export function validateLog(
  input: Partial<Record<keyof LogInput, unknown>>,
  context: {
    today: string;
    placedOn?: string;
    aliveBefore?: number;
    layer?: boolean;
    breeder?: boolean;
    cocksBefore?: number;
  },
) {
  const errors: Partial<Record<keyof LogInput, string>> = {};
  if (typeof input.batchId !== "string" || !input.batchId) errors.batchId = "Choose the batch.";

  const date = input.date;
  if (typeof date !== "string" || !isISODate(date)) errors.date = "Choose the day.";
  else if (date > context.today) errors.date = "Log today or an earlier day, not the future.";
  else if (context.placedOn && date < context.placedOn) errors.date = `This batch was placed on ${context.placedOn}.`;
  const end = input.endDate;
  if (end !== null && end !== undefined && !errors.date) {
    if (typeof end !== "string" || !isISODate(end) || end < (date as string))
      errors.endDate = "Choose the last day it covers.";
    else if (end > context.today) errors.endDate = "It can cover up to today, not the future.";
    else if (spanDays(date as string, end) > MAX_SPAN_DAYS)
      errors.endDate = `A log covers ${MAX_SPAN_DAYS} days at most.`;
  }

  for (const field of ["deaths", "culls"] as const)
    if (!count(input[field])) errors[field] = "Enter 0 or more, as a whole number.";
  // Logs from before sick birds were counted (one waiting on a phone, say) have none.
  const sick = input.sick ?? 0;
  if (!count(sick)) errors.sick = "Enter 0 or more, as a whole number.";
  const cockDeaths = input.cockDeaths ?? 0;
  if (!count(cockDeaths)) errors.cockDeaths = "Enter 0 or more, as a whole number.";
  else if (cockDeaths > 0 && context.breeder === false) errors.cockDeaths = "Cocks are logged for breeder flocks only.";
  else if (context.cocksBefore !== undefined && cockDeaths > context.cocksBefore)
    errors.cockDeaths = `Only ${context.cocksBefore.toLocaleString("en-NG")} cocks were left.`;

  if (input.feedSource === "bags") {
    if (!count(input.feedBags) || (input.feedBags as number) > 1000)
      errors.feedBags = "Enter the bags opened, 0 or more.";
    if (!isLevel(input.bagLeftBefore)) errors.bagLeftBefore = "Say how full the open bag was to start with.";
    if (!isLevel(input.bagLeft)) errors.bagLeft = "Say how full the open bag is now.";
    else if (
      !errors.feedBags &&
      !errors.bagLeftBefore &&
      bagsUsed({
        before: input.bagLeftBefore as number,
        opened: input.feedBags as number,
        after: input.bagLeft as number,
      }) < 0
    )
      errors.bagLeft = "That's more than was in the bag before. Did someone add feed? Check the bags opened.";
  } else if (input.feedSource !== "kg" && input.feedSource !== undefined)
    errors.feedSource = "Choose how the feed was counted.";
  else if (!amount(input.feedKg, 100_000)) errors.feedKg = "Enter the feed used in kg (0 if none).";
  else if (Math.round((input.feedKg as number) * 10) !== (input.feedKg as number) * 10)
    errors.feedKg = "Use one decimal place at most.";
  if (typeof input.feedType !== "string" || input.feedType.length > 40) errors.feedType = "Use at most 40 characters.";
  const item = input.feedItemId;
  if (item !== null && item !== undefined && (typeof item !== "string" || !/^[a-f\d]{24}$/i.test(item)))
    errors.feedItemId = "Choose a feed from your stock.";
  if (input.waterLitres !== null && input.waterLitres !== undefined && !amount(input.waterLitres, 1_000_000))
    errors.waterLitres = "Enter litres, or leave it empty.";
  const weight = input.avgWeightGrams;
  if (weight !== null && weight !== undefined && (!count(weight) || weight < 20 || weight > 8000))
    errors.avgWeightGrams = "Enter the average weight in grams (20 to 8,000), or leave it empty.";
  if (typeof input.notes !== "string" || input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  if (input.entry !== undefined && !(ENTRIES as readonly unknown[]).includes(input.entry))
    errors.entry = "Choose the simple or the detailed log.";
  const supplies = input.supplies ?? [];
  if (!Array.isArray(supplies) || supplies.length > MAX_SUPPLIES)
    errors.supplies = `At most ${MAX_SUPPLIES} things used.`;
  else {
    const seen = new Set<string>();
    for (const raw of supplies as Partial<Supply>[]) {
      const ok =
        typeof raw?.itemId === "string" &&
        /^[a-f\d]{24}$/i.test(raw.itemId) &&
        amount(raw.quantity, 1_000_000) &&
        (raw.quantity as number) > 0;
      if (!ok) errors.supplies = "Choose each thing used and how much.";
      else if (seen.has(raw.itemId!)) errors.supplies = "Each thing once: add up the amounts.";
      else seen.add(raw.itemId!);
      if (errors.supplies) break;
    }
  }

  const eggs = input.eggs as Partial<Eggs> | null | undefined;
  if (eggs !== null && eggs !== undefined) {
    if (context.layer === false) errors.eggs = "Eggs are logged for layer batches only.";
    else if (typeof eggs !== "object" || !count(eggs.collected) || eggs.collected > 10_000_000)
      errors.eggs = "Enter the eggs collected, as a whole number.";
    else if (!count(eggs.cracked) || eggs.cracked > eggs.collected)
      errors.eggs = "Cracked eggs can't be more than those collected.";
    else if (eggs.sizes !== null && eggs.sizes !== undefined) {
      const sizes = EGG_SIZES.map((k) => (eggs.sizes as Record<string, unknown>)[k]);
      if (!sizes.every(count)) errors.eggs = "Enter each size as a whole number, or 0.";
      else if ((sizes as number[]).reduce((a, b) => a + b, 0) > eggs.collected - eggs.cracked)
        errors.eggs = "The sizes add up to more than the good eggs.";
    }
  }

  const alive = context.aliveBefore;
  const removed = [input.deaths, input.culls].every(count) ? (input.deaths as number) + (input.culls as number) : 0;
  if (alive !== undefined && removed > alive && !errors.deaths)
    errors.deaths = `Only ${alive.toLocaleString("en-NG")} birds were left; deaths and culls add up to ${removed.toLocaleString("en-NG")}.`;
  // Sick birds are among the living: no more than are left after this log's deaths and culls.
  else if (alive !== undefined && count(sick) && sick > alive - removed && !errors.sick)
    errors.sick = `Only ${(alive - removed).toLocaleString("en-NG")} birds are left to fall sick.`;
  return errors;
}
