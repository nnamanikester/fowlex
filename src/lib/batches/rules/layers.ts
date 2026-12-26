import { addDays } from "@/lib/dates";

import { PHASE_LABELS, type Phase, ageOn, daysBetween } from "./ages";
import { type BatchInput, type BatchType } from "./kinds";

export type LayerStage = "rearing" | "laying" | "spent";
export const LAYER_STAGE_LABELS: Record<LayerStage, string> = {
  rearing: "Rearing",
  laying: "Laying",
  spent: "End of lay",
};
type Layer = Pick<BatchInput, "placedOn" | "ageAtPlacementDays" | "pointOfLayAgeDays" | "layWeeks">;
/** The day a layer batch reaches point of lay. */
export const pointOfLayOn = (b: Layer) => addDays(b.placedOn, b.pointOfLayAgeDays - b.ageAtPlacementDays);
/** The day its expected laying period ends: the hens are spent and sold. */
export const endOfLayOn = (b: Layer) => addDays(pointOfLayOn(b), b.layWeeks * 7);
/** Where a layer batch is: rearing to point of lay, laying, or past its laying period. */
export function layerStage(b: Layer, today: string): LayerStage {
  if (today < pointOfLayOn(b)) return "rearing";
  return today < endOfLayOn(b) ? "laying" : "spent";
}

/**
 * A layer batch's year at a glance: its stage, how far through it (0 to 1), and in words —
 * "4 weeks to point of lay", "Week 12 of 52 laying", "Laying period ended".
 */
export function layerTimeline(b: Layer, today: string) {
  const stage = layerStage(b, today);
  const weeks = (days: number) => Math.max(1, Math.ceil(days / 7));
  if (stage === "rearing") {
    const left = daysBetween(today, pointOfLayOn(b));
    const age = ageOn(b, today);
    return {
      stage,
      progress: Math.max(0, Math.min(1, age / b.pointOfLayAgeDays)),
      text: `${weeks(left)} week${weeks(left) === 1 ? "" : "s"} to point of lay`,
    };
  }
  if (stage === "laying") {
    const into = daysBetween(pointOfLayOn(b), today);
    return {
      stage,
      progress: Math.min(1, into / (b.layWeeks * 7)),
      text: `Week ${Math.floor(into / 7) + 1} of ${b.layWeeks} laying`,
    };
  }
  return { stage, progress: 1, text: "Laying period ended" };
}

/** What a batch's badge says: a laying flock's stage while it's on the farm, else its phase. */
export function stageLabel(b: Layer & { type: BatchType; phase: Phase }, today: string): string {
  if (b.type === "layer" && b.phase === "active") return LAYER_STAGE_LABELS[layerStage(b, today)];
  return PHASE_LABELS[b.phase];
}

/** The day the batch reaches its target sell age. */
export const targetDate = (b: Pick<BatchInput, "placedOn" | "ageAtPlacementDays" | "targetSellAgeDays">) =>
  addDays(b.placedOn, b.targetSellAgeDays - b.ageAtPlacementDays);
