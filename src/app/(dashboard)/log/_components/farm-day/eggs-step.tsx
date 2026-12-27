"use client";

import { Count, Question } from "@/components/flow";
import { trays } from "@/lib/logs/rules";

import { collectedOf, NO_EGGS } from "./given";
import { type DayBatch, layersOf } from "./plan";
import { type FarmDayModel } from "./use-farm-day";

/** A laying batch's eggs: full trays, loose eggs, and cracked. With one laying batch, it's just "the eggs". */
export function EggsStep({ m, batch }: { m: FarmDayModel; batch: DayBatch }) {
  const e = m.answers.eggs[batch.id] ?? NO_EGGS;
  const one = layersOf(m.batches).length === 1;
  const set = (change: Partial<typeof e>) => m.setEggs(batch.id, change);
  return (
    <Question
      title={one ? "How many eggs were collected?" : `How many eggs from ${batch.code}?`}
      hint={collectedOf(e) ? `${trays(collectedOf(e))} in all.` : `${batch.houseName}. Count the cracked ones too.`}
    >
      <div className="space-y-6">
        <Count
          id={`trays-${batch.id}`}
          label="Full trays"
          unit="Tray"
          value={e.trays}
          onChange={(t) => set({ trays: t })}
        />
        <Count
          id={`pieces-${batch.id}`}
          label="Loose eggs"
          unit="Egg"
          value={e.pieces}
          max={29}
          onChange={(p) => set({ pieces: p })}
        />
        <Count
          id={`cracked-${batch.id}`}
          label="How many cracked?"
          unit="Cracked egg"
          value={e.cracked}
          onChange={(c) => set({ cracked: c })}
          invalid={m.tried && !!m.problem}
        />
      </div>
    </Question>
  );
}
