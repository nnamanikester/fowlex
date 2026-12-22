"use client";

import { SceneSlot } from "@/components/site/scene/scene-slot";

const loadDay = () => import("./day");

/**
 * The day's scene beside the four hours. It has no poster of its own: below level 2 the hours with
 * their phone screens are the whole section, and CSS keeps this slot out of the layout.
 */
export function DaySlot() {
  return <SceneSlot className="s-day-scene" load={loadDay} poster={null} />;
}
