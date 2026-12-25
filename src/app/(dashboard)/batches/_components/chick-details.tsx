"use client";

import { ListChecks } from "lucide-react";

import { WholeField } from "./chick-steps";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { BATCH_TYPE_LABELS, type BatchType, BREEDS, LAYER_BREEDS } from "@/lib/batches/rules";

/** What's rarely changed when chicks go in: the day they arrived, the dead and free ones, their age, notes. */
export type Rare = { placedOn: string; dead: number; extras: number; age: number; notes: string };
export type Targets = {
  targetSellAgeDays: number;
  targetWeightGrams: number;
  pointOfLayAgeDays: number;
  layWeeks: number;
};

/**
 * Chicks going in, under "More detail": the kind and breed (from the last batch), the targets (the
 * last batch's of that kind), and for chicks already here the day they arrived, the dead on arrival,
 * free extras, their age and notes. A layer flock kept with cocks opens the full form (`onFull`).
 */
export function ChickDetails({
  book,
  today,
  type,
  onType,
  breed,
  onBreed,
  rare,
  onRare,
  targets,
  onTargets,
  onFull,
}: {
  book: boolean;
  today: string;
  type: BatchType;
  onType: (type: BatchType) => void;
  breed: string;
  onBreed: (breed: string) => void;
  rare: Rare;
  onRare: (rare: Rare) => void;
  targets: Targets;
  onTargets: (targets: Targets) => void;
  onFull?: () => void;
}) {
  const layer = type === "layer";
  const set = (change: Partial<Rare>) => onRare({ ...rare, ...change });
  return (
    <>
      <div className="space-y-1.5">
        <span className="text-sm font-semibold text-fg">What they&apos;re for</span>
        <Segmented<BatchType>
          label="What they're for"
          className="w-full"
          value={type}
          onChange={onType}
          options={[
            { value: "broiler", label: `${BATCH_TYPE_LABELS.broiler}: meat` },
            { value: "layer", label: `${BATCH_TYPE_LABELS.layer}: eggs` },
          ]}
        />
      </div>
      <Field id="breed" label="Breed">
        {(a11y) => (
          <>
            <Input
              {...a11y}
              value={breed}
              maxLength={60}
              list="chick-breeds"
              autoComplete="off"
              placeholder={layer ? "Isa Brown" : "Arbor Acres"}
              onChange={(e) => onBreed(e.target.value)}
            />
            <datalist id="chick-breeds">
              {(layer ? LAYER_BREEDS : BREEDS).map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      {!book && (
        <>
          <Field id="placedOn" label="The day they arrived">
            {(a11y) => (
              <Input
                {...a11y}
                type="date"
                value={rare.placedOn}
                max={today}
                onChange={(e) => e.target.value && set({ placedOn: e.target.value })}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <WholeField
              id="deadOnArrival"
              label="Dead on arrival"
              value={rare.dead}
              onChange={(dead) => set({ dead })}
            />
            <WholeField
              id="freeExtras"
              label="Free extras"
              hint="Not paid for"
              value={rare.extras}
              onChange={(extras) => set({ extras })}
            />
          </div>
          <WholeField
            id="ageAtPlacementDays"
            label="Age when they arrived (days)"
            hint="0 for day-old chicks"
            value={rare.age}
            onChange={(age) => set({ age })}
          />
        </>
      )}
      {layer ? (
        <div className="grid grid-cols-2 gap-3">
          <WholeField
            id="pointOfLayAgeDays"
            label="Start laying at (weeks)"
            value={Math.round(targets.pointOfLayAgeDays / 7)}
            onChange={(w) => onTargets({ ...targets, pointOfLayAgeDays: w * 7 })}
          />
          <WholeField
            id="layWeeks"
            label="Laying for (weeks)"
            value={targets.layWeeks}
            onChange={(w) => onTargets({ ...targets, layWeeks: w })}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <WholeField
            id="targetSellAgeDays"
            label="Sell at (days old)"
            value={targets.targetSellAgeDays}
            onChange={(d) => onTargets({ ...targets, targetSellAgeDays: d })}
          />
          <WholeField
            id="targetWeightGrams"
            label="Target weight (grams)"
            value={targets.targetWeightGrams}
            onChange={(g) => onTargets({ ...targets, targetWeightGrams: g })}
          />
        </div>
      )}
      <Field id="notes" label="Notes" hint="Optional">
        {(a11y) => (
          <Textarea
            {...a11y}
            rows={2}
            maxLength={500}
            value={rare.notes}
            onChange={(e) => set({ notes: e.target.value })}
          />
        )}
      </Field>
      {!book && layer && onFull && (
        <Button variant="secondary" fullWidth changes={false} onClick={onFull}>
          <ListChecks /> Kept with cocks to hatch eggs? Use the full form
        </Button>
      )}
    </>
  );
}
