/**
 * Batch rules shared by the form and the server. Browser-safe: no models or database here.
 * Dates are Lagos calendar days ("YYYY-MM-DD"); money is kobo; weights are grams.
 */

export {
  BATCH_TYPES,
  BATCH_TYPE_LABELS,
  BATCH_STATUSES,
  BREEDS,
  LAYER_BREEDS,
  LIMITS,
  DEFAULTS,
  LAYER_DEFAULTS,
  type BatchType,
  type BatchInput,
} from "./kinds";
export { MATING, hensPerCock, canSetEggs, placedCount, paidCount, chickCostKobo, shortfall } from "./counts";
export { daysBetween, ageOn, formatAge, phaseOf, PHASE_LABELS, type Phase } from "./ages";
export {
  LAYER_STAGE_LABELS,
  pointOfLayOn,
  endOfLayOn,
  layerStage,
  layerTimeline,
  stageLabel,
  targetDate,
  type LayerStage,
} from "./layers";
export { validateBatch } from "./validate";
