import { addDays, isISODate } from "@/lib/dates";

import { BATCH_TYPES, type BatchInput, type BatchType, LIMITS } from "./kinds";

const int = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);

/** Field → message for anything wrong; empty when fine. `today` is Lagos today. */
export function validateBatch(input: Partial<Record<keyof BatchInput, unknown>>, today: string) {
  const errors: Partial<Record<keyof BatchInput, string>> = {};
  const type = input.type ?? "broiler";
  if (!BATCH_TYPES.includes(type as BatchType)) errors.type = "Choose broilers or layers.";
  if (typeof input.houseId !== "string" || !input.houseId) errors.houseId = "Choose the house the chicks go into.";

  const placedOn = input.placedOn;
  if (typeof placedOn !== "string" || !isISODate(placedOn)) errors.placedOn = "Choose the day the chicks were placed.";
  else if (placedOn > addDays(today, LIMITS.daysAhead))
    errors.placedOn = `Use a date within ${LIMITS.daysAhead} days from today.`;
  else if (placedOn < addDays(today, -LIMITS.daysBack)) errors.placedOn = "Use a date within the last year.";

  const breed = typeof input.breed === "string" ? input.breed.trim() : "";
  if (!breed) errors.breed = "Enter the breed, like Arbor Acres.";
  else if (breed.length > 60) errors.breed = "Use at most 60 characters.";

  const { delivered, deadOnArrival, freeExtras } = input;
  if (!int(delivered) || delivered < 1) errors.delivered = "Enter how many chicks arrived, as a whole number.";
  else if (delivered > LIMITS.chicks) errors.delivered = `Use at most ${LIMITS.chicks.toLocaleString("en-NG")}.`;
  const deliveredOk = int(delivered) && delivered >= 1;
  if (!int(deadOnArrival) || deadOnArrival < 0) errors.deadOnArrival = "Enter 0 or more.";
  else if (deliveredOk && deadOnArrival >= delivered)
    errors.deadOnArrival = "At least one chick must be alive to place.";
  if (!int(freeExtras) || freeExtras < 0) errors.freeExtras = "Enter 0 or more.";
  else if (deliveredOk && freeExtras >= delivered)
    errors.freeExtras = "Free extras must be fewer than the chicks delivered.";

  const price = input.pricePerChickKobo;
  if (!int(price) || price < 0) errors.pricePerChickKobo = "Enter the price per chick (0 if they were free).";
  else if (price > LIMITS.pricePerChickKobo)
    errors.pricePerChickKobo = "That's more than any chick costs. Check the amount.";

  if (
    input.supplierId !== null &&
    input.supplierId !== undefined &&
    (typeof input.supplierId !== "string" || !/^[a-f\d]{24}$/i.test(input.supplierId))
  )
    errors.supplierId = "Choose the hatchery again.";
  if (typeof input.supplierName !== "string") errors.supplierName = "Enter text.";
  else if (input.supplierName.length > 80) errors.supplierName = "Use at most 80 characters.";

  const age = input.ageAtPlacementDays;
  if (!int(age) || age < 0 || age > LIMITS.ageAtPlacementDays)
    errors.ageAtPlacementDays = `Use 0 (day-old chicks) to ${LIMITS.ageAtPlacementDays} days.`;

  if (type === "layer") {
    const pol = input.pointOfLayAgeDays;
    const [minPol, maxPol] = LIMITS.pointOfLayAgeDays;
    if (!int(pol) || pol < minPol || pol > maxPol)
      errors.pointOfLayAgeDays = `Use ${minPol / 7} to ${maxPol / 7} weeks.`;
    const weeks = input.layWeeks;
    const [minW, maxW] = LIMITS.layWeeks;
    if (!int(weeks) || weeks < minW || weeks > maxW) errors.layWeeks = `Use ${minW} to ${maxW} weeks.`;
    if (input.breeder !== undefined && typeof input.breeder !== "boolean") errors.breeder = "Choose yes or no.";
    else if (input.breeder) {
      const cocks = input.cocks;
      if (!int(cocks) || cocks < 1) errors.cocks = "Enter how many cocks are with the hens.";
      else if (int(delivered) && cocks > delivered) errors.cocks = "There can't be more cocks than hens.";
      const price = input.pricePerCockKobo ?? 0;
      if (!int(price) || price < 0) errors.pricePerCockKobo = "Enter the price per cock (0 if they were free).";
      else if (price > LIMITS.pricePerChickKobo)
        errors.pricePerCockKobo = "That's more than any cock costs. Check the amount.";
    }
    if (typeof input.notes !== "string") errors.notes = "Enter text.";
    else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
    return errors;
  }

  const sell = input.targetSellAgeDays;
  const [minSell, maxSell] = LIMITS.sellAgeDays;
  if (!int(sell) || sell < minSell || sell > maxSell) errors.targetSellAgeDays = `Use ${minSell} to ${maxSell} days.`;
  else if (int(age) && sell <= age) errors.targetSellAgeDays = "The sell age must be after the age at placement.";

  const weight = input.targetWeightGrams;
  const [minW, maxW] = LIMITS.weightGrams;
  if (!int(weight) || weight < minW || weight > maxW)
    errors.targetWeightGrams = `Use ${minW / 1000} to ${maxW / 1000} kg.`;

  if (typeof input.notes !== "string") errors.notes = "Enter text.";
  else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  return errors;
}
