"use client";

import { hensPerCock, MATING } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";

import { Fact } from "./fact";
import { n } from "./helpers";

/**
 * A breeder flock's cocks: how many are left and the hens to each, warning when there are too few
 * cocks for the eggs to be fertile.
 */
export function Breeding({ batch }: { batch: BatchView }) {
  const ratio = hensPerCock(batch.liveBirds, batch.liveCocks);
  const few = ratio === null || ratio > MATING.most;
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Fact label="Breeder flock" value={`${n(batch.liveCocks)} of ${n(batch.cocks)} cocks`} />
        <Fact
          label="Hens to a cock"
          value={ratio === null ? "No cocks left" : `1 to ${ratio.toLocaleString("en-NG")}`}
        />
      </dl>
      {few && (
        <p role="alert" className="rounded-lg bg-warning-subtle px-3 py-2 text-sm text-fg">
          {ratio === null
            ? "No cocks are left with the hens, so their eggs won't hatch."
            : `More than ${MATING.most} hens to each cock: fewer eggs will be fertile.`}{" "}
          Add cocks to get back to about 1 to {MATING.hensPerCock}.
        </p>
      )}
    </div>
  );
}
