"use client";

import { CircleCheck, House } from "lucide-react";

import { FlowProgress, FlowStep } from "@/components/flow";
import { EmptyState, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";

import { BatchStep } from "./batch-step";
import { CheckStep } from "./check-step";
import { CountsStep } from "./counts-step";
import { EggsStep } from "./eggs-step";
import { FeedStep } from "./feed-step";
import { LogDone } from "./log-done";
import { MedicineStep } from "./medicine-step";
import { NormalStep } from "./normal-step";
import { NotesStep } from "./notes-step";
import { PeriodStep } from "./period-step";
import { simpleLogActions } from "./simple-log-actions";
import { simpleLogPlan } from "./simple-log-plan";
import { StepBar } from "./step-bar";
import { type SimpleLogProps, useSimpleLog } from "./use-simple-log";
import { UsedStep } from "./used-step";
import { VaccinesStep } from "./vaccines-step";
import { WaitingNotice } from "./waiting-notice";
import { WeightStep } from "./weight-step";

/**
 * The daily log for farm hands: one question a screen, big buttons, nothing to measure. Which
 * house, for today, last week, last month or the days not logged yet, was everything normal, how
 * many fell sick or died, the bags of feed opened and how full the open bag is, the vaccines that
 * were due, anything else used from the store, a weight if they weighed, then a check in plain
 * words before it's saved. The same log as the detailed screen, so reports don't care which wrote it.
 */
export function SimpleLog(props: SimpleLogProps) {
  const s = useSimpleLog(props);
  const { flows } = s;
  if (!props.batches.length)
    return (
      <Panel>
        <EmptyState
          icon={<CircleCheck />}
          title="No birds to log"
          description="Logs are kept for batches that are growing or selling. Once chicks are placed, they show here."
          // Chicks that came today go in from here (adding a house on the way when there's none), and
          // the log carries on with them.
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

  const plan = simpleLogPlan(s);
  const m = { ...s, ...plan, ...simpleLogActions({ ...s, ...plan }) };
  if (m.done) return <LogDone m={m} done={m.done} />;

  const { normal, at, steps, index } = m;
  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      <WaitingNotice m={m} />

      <FlowProgress index={index} count={normal === null ? null : steps.length} />

      <FlowStep id={at} order={steps}>
        <BatchStep m={m} />

        <PeriodStep m={m} />

        <NormalStep m={m} />

        <CountsStep m={m} />

        <EggsStep m={m} />

        <FeedStep m={m} />

        <VaccinesStep m={m} />

        <MedicineStep m={m} />

        <UsedStep m={m} />

        <WeightStep m={m} />

        <NotesStep m={m} />

        <CheckStep m={m} />
      </FlowStep>

      <StepBar m={m} />
    </div>
  );
}
