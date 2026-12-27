"use client";

import { CircleCheck, CloudOff, House } from "lucide-react";

import { FlowBar, FlowProgress, FlowStep, nextAction } from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { EmptyState, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";

import { BatchStep } from "./batch-step";
import { CheckDay, DayDone, DayLogged } from "./day-ends";
import { Alright, WhichBatches, WhichDay } from "./day-steps";
import { EggsStep } from "./eggs-step";
import { medAt } from "./given";
import { MedBatches, MedDose, MedicineAsk, MedMore, MedWhich } from "./medicine-steps";
import { finAt } from "./store-plan";
import { FinHow, FinMore, FinWhich, StoreAsk } from "./store-steps";
import { WeighStep } from "./weigh-step";
import { type FarmDayProps, useFarmDay } from "./use-farm-day";

/**
 * The daily log: the farm's, once a day (docs/daily-log.md). It asks "Is everything alright on the
 * farm today?" and only then what happened: which batches weren't, and what happened in each. One
 * save logs every batch with birds; with no signal it waits on the phone as one save.
 */
export function FarmDay(props: FarmDayProps) {
  const m = useFarmDay(props);
  const flows = useFlows();
  if (!props.batches.length)
    return (
      <Panel>
        <EmptyState
          icon={<CircleCheck />}
          title="No birds to log"
          description="The farm's day is logged once batches have birds. Once chicks are placed, they show here."
          action={
            flows.can("batch") ? (
              <Button size="sm" onClick={() => flows.open("batch", { prefill: { mode: "place" } })}>
                <House /> Chicks go in
              </Button>
            ) : undefined
          }
        />
      </Panel>
    );
  if (m.mode.kind === "done") return <DayDone m={m} />;
  if (m.logged) return <DayLogged m={m} />;

  const { at, steps, index, answers, batches } = m;
  const batch = at.startsWith("batch:") ? batches.find((b) => `batch:${b.id}` === at) : undefined;
  // "Step 1" until the first answer says which way it goes; then the whole path.
  const count = answers.fine === null ? null : steps.length;
  const layer = at.startsWith("eggs:") ? batches.find((b) => `eggs:${b.id}` === at) : undefined;
  const med = medAt(at);
  const fin = finAt(at);
  const weigh = at.startsWith("weigh:") ? batches.find((b) => `weigh:${b.id}` === at) : undefined;
  // Answered by a tap: they go on by themselves.
  const choosing =
    at === "alright" ||
    at === "medicine" ||
    at === "med-more" ||
    med?.part === "which" ||
    at === "store" ||
    at === "fin-more" ||
    fin?.part === "which";
  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      {m.waiting && (
        <p
          role="status"
          className="flex items-center gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
        >
          <CloudOff className="size-5 shrink-0 text-warning-fg" aria-hidden />
          This day is already logged on this phone, waiting to send. Saving changes it.
        </p>
      )}
      <FlowProgress index={index} count={count} />
      <FlowStep id={at} order={steps}>
        {at === "day" && <WhichDay m={m} />}
        {at === "alright" && <Alright m={m} />}
        {at === "which" && <WhichBatches m={m} />}
        {batch && <BatchStep key={batch.id} m={m} batch={batch} />}
        {at === "medicine" && <MedicineAsk m={m} />}
        {med?.part === "which" && <MedWhich m={m} i={med.i} />}
        {med?.part === "batches" && <MedBatches m={m} i={med.i} />}
        {med?.part === "dose" && <MedDose m={m} i={med.i} />}
        {at === "med-more" && <MedMore m={m} />}
        {layer && <EggsStep key={layer.id} m={m} batch={layer} />}
        {at === "store" && <StoreAsk m={m} />}
        {fin?.part === "which" && <FinWhich m={m} i={fin.i} />}
        {fin?.part === "how" && <FinHow m={m} i={fin.i} />}
        {at === "fin-more" && <FinMore m={m} />}
        {weigh && <WeighStep key={weigh.id} m={m} batch={weigh} />}
        {at === "check" && <CheckDay m={m} />}
      </FlowStep>
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
        <FlowBar
          onBack={m.back}
          busy={m.busy}
          problem={(m.tried && m.problem) || m.failure?.message}
          primary={
            at === "check"
              ? { label: "Save", icon: <CircleCheck />, loading: m.busy, onClick: () => void m.save() }
              : choosing
                ? null
                : nextAction(m.next)
          }
        />
      </div>
    </div>
  );
}
