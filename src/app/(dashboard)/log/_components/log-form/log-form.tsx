"use client";

import { CircleCheck } from "lucide-react";

import { Field } from "@/components/auth";
import { HealthAlerts } from "@/components/health-alerts";
import { EmptyState, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { DecimalInput } from "@/components/ui/decimal-input";
import { needsAttention, vaccinationPlan, withdrawalUntil } from "@/lib/health/rules";
import { askedInLog, type Category } from "@/lib/inventory/rules";
import { spanLabel } from "@/lib/logs/rules";

import { BatchPicker } from "./batch-picker";
import { BirdCounts } from "./bird-counts";
import { EggsCollected } from "./eggs-collected";
import { FeedUsed } from "./feed-used";
import { HealthGiven } from "./health-given";
import { day } from "./helpers";
import { logFormActions } from "./log-form-actions";
import { OutboxNotice } from "./outbox-notice";
import { SuppliesUsed } from "./supplies-used";
import { type LogFormProps, useLogForm } from "./use-log-form";
import { WhenLogged } from "./when-logged";

/**
 * The staff's daily log, built for a phone in a poultry house: pick the batch and day, tap the
 * counts, enter feed, save. An existing log for that day opens for editing. With no signal, the
 * log waits on the phone and sends itself later.
 */
export function LogForm(props: LogFormProps) {
  const f = useLogForm(props);
  if (!props.batches.length)
    return (
      <Panel>
        <EmptyState
          icon={<CircleCheck />}
          title="No batches to log"
          description="Logs are kept for batches that are growing or selling. Once chicks are placed, their batch shows here."
        />
      </Panel>
    );

  const m = { ...f, ...logFormActions(f) };
  const {
    health,
    stock,
    today,
    date,
    vaccines,
    setVaccines,
    others,
    setOthers,
    busy,
    failure,
    batch,
    existing,
    choices,
    over,
    values,
    span_,
    show,
    set,
    save,
  } = m;
  return (
    <form
      noValidate
      className="space-y-6 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <OutboxNotice m={m} />

      <BatchPicker m={m} />
      {batch && (
        <HealthAlerts
          attention={needsAttention(
            vaccinationPlan(
              batch,
              new Map(
                health.filter((e) => e.batchId === batch.id && e.scheduleKey).map((e) => [e.scheduleKey!, e.date]),
              ),
              today,
            ),
          )}
          withdrawal={withdrawalUntil(
            health.filter((e) => e.batchId === batch.id),
            today,
          )}
          href={`/batches/${batch.id}?tab=health`}
        />
      )}

      <WhenLogged m={m} />

      <BirdCounts m={m} />

      {batch?.type === "layer" && (
        <EggsCollected eggs={values.eggs} onChange={(eggs) => set("eggs", eggs)} error={show("eggs")} over={over} />
      )}

      <FeedUsed m={m} />

      <Field id="waterLitres" label="Water (litres)" error={show("waterLitres")} hint="Optional">
        {(a11y) => (
          <DecimalInput
            {...a11y}
            className="num"
            value={values.waterLitres}
            onValueChange={(n) => set("waterLitres", n)}
          />
        )}
      </Field>

      {batch && (
        <HealthGiven
          due={needsAttention(
            vaccinationPlan(
              batch,
              new Map(
                health.filter((e) => e.batchId === batch.id && e.scheduleKey).map((e) => [e.scheduleKey!, e.date]),
              ),
              span_ ?? date,
            ),
          )}
          stock={stock.filter((i) => i.category === "vaccine" || i.category === "medication")}
          ticked={vaccines}
          onChange={setVaccines}
          others={others}
          onOthers={setOthers}
          names={[...new Set(vaccinationPlan(batch, new Map(), today).map((d) => d.vaccine))]}
        />
      )}

      <SuppliesUsed
        stock={stock.filter(
          (i) =>
            askedInLog({ category: i.category as Category, logDaily: i.logDaily }) ||
            values.supplies.some((x) => x.itemId === i.id),
        )}
        supplies={values.supplies}
        onChange={(supplies) => set("supplies", supplies)}
        error={show("supplies")}
        over={over}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="avgWeightGrams"
          label="Average weight (kg)"
          error={show("avgWeightGrams")}
          hint="Optional: weigh 10 or more birds from different spots and divide."
        >
          {(a11y) => (
            <DecimalInput
              {...a11y}
              className="num"
              placeholder="1.25"
              value={values.avgWeightGrams === null ? null : values.avgWeightGrams / 1000}
              onValueChange={(n) => set("avgWeightGrams", n === null ? null : Math.round(n * 1000))}
            />
          )}
        </Field>
      </div>

      <Field id="notes" label="Notes" error={show("notes")} hint="Optional: anything unusual">
        {(a11y) => (
          <Textarea
            {...a11y}
            rows={2}
            maxLength={500}
            value={values.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
        )}
      </Field>

      {/* Above the tab bar on phones, in thumb's reach. */}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
        <ActionFeedback action={{ failure }} className="mb-2" />
        <Button type="submit" size="lg" fullWidth loading={busy}>
          {existing
            ? "Save changes"
            : span_
              ? `Save log for ${choices.find((c) => c.from === date)?.label.toLowerCase() ?? spanLabel(date, span_)}`
              : `Save log for ${date === today ? "today" : day(date)}`}
        </Button>
      </div>
    </form>
  );
}
