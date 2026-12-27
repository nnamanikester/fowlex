"use client";

import { StatCard } from "@/components/kit";
import { formatAge, LAYER_STAGE_LABELS, layerTimeline, pointOfLayOn, targetDate } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";

import { day, n } from "./helpers";

/** Where the batch stands: live birds, age, mortality and its target (or, for layers, its stage). */
export function BatchStats({ batch: b, today }: { batch: BatchView; today: string }) {
  const daysLeft = b.targetSellAgeDays - b.ageDays;
  const layer = b.type === "layer" ? layerTimeline(b, today) : null;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Live birds" value={n(b.liveBirds)} hint={`of ${n(b.placed)} placed`} />
      <StatCard
        label="Age"
        value={b.phase === "planned" ? "Not placed" : formatAge(b.ageDays).split(" · ")[0]}
        hint={b.phase === "planned" ? `Arrives ${day(b.placedOn)}` : formatAge(b.ageDays).split(" · ")[1]}
      />
      <StatCard
        label="Mortality"
        value={`${b.placed ? (((b.totals.deaths + b.totals.culls) / b.placed) * 100).toFixed(1) : "0.0"}%`}
        hint={`${n(b.totals.deaths)} dead, ${n(b.totals.culls)} culled${b.totals.sold ? `, ${n(b.totals.sold)} sold` : ""}`}
      />
      {layer ? (
        <StatCard
          label={LAYER_STAGE_LABELS[layer.stage]}
          value={layer.text}
          hint={`Point of lay ${day(pointOfLayOn(b))}`}
        />
      ) : (
        <StatCard
          label="To target"
          value={b.phase === "planned" ? `${b.targetSellAgeDays} days` : daysLeft > 0 ? `${daysLeft} days` : "Reached"}
          hint={`${(b.targetWeightGrams / 1000).toFixed(1)} kg by ${day(targetDate(b))}`}
        />
      )}
    </div>
  );
}
