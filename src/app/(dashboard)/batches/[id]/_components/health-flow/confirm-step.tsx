"use client";

import { ConfirmSentence, CountStep, MoreDetail, Question } from "@/components/flow";
import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { type PaidHow } from "@/lib/health/flow";
import { type HealthKind, ROUTES } from "@/lib/health/rules";
import { cn } from "@/lib/utils";

/** The last step: the sentence to check, and everything else under More detail. */
export function ConfirmStep({
  kind,
  sentence,
  meat,
  givenBy,
  setGivenBy,
  method,
  setRoute,
  fromPlan,
  item,
  count,
  setCount,
  costKobo,
  setCostKobo,
  cost,
  paid,
  setPaid,
  usualPaid,
  name,
  setName,
  when,
  date,
  setDate,
  placedOn,
  today,
  notes,
  setNotes,
}: {
  kind: HealthKind;
  sentence: string;
  meat: string | null;
  givenBy: string;
  setGivenBy: (v: string) => void;
  method: string;
  setRoute: (v: string) => void;
  fromPlan: boolean;
  item: { name: string; unit: string } | null;
  count: number;
  setCount: (v: number) => void;
  costKobo: number | null;
  setCostKobo: (v: number | null) => void;
  cost: number;
  paid: PaidHow | null;
  setPaid: (v: PaidHow) => void;
  usualPaid: PaidHow | null;
  name: string;
  setName: (v: string) => void;
  when: "today" | "other" | null;
  date: string;
  setDate: (v: string) => void;
  placedOn: string;
  today: string;
  notes: string;
  setNotes: (v: string) => void;
}) {
  return (
    <Question title="Is this right?">
      <div className="space-y-4">
        <ConfirmSentence>
          {sentence}
          {meat && <span className="mt-2 block text-lg text-warning-fg">{meat}</span>}
        </ConfirmSentence>
        <MoreDetail>
          {kind !== "vet-visit" && (
            <Field id="health-givenBy" label="Who gave it" hint="Optional">
              {(a11y) => (
                <Input {...a11y} maxLength={120} value={givenBy} onChange={(e) => setGivenBy(e.target.value)} />
              )}
            </Field>
          )}
          {kind !== "vet-visit" && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-fg">How it was given</legend>
              <div className="flex flex-wrap gap-2">
                {[...new Set([...ROUTES, method])].map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={method === r}
                    onClick={() => setRoute(r)}
                    className={cn(
                      "focus-ring min-h-11 rounded-full border-2 px-4 text-base font-semibold",
                      method === r ? "border-brand bg-brand-subtle text-fg" : "border-line bg-surface text-fg-muted",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {fromPlan && item && (
            <CountStep
              id="health-used"
              label={`${item.name} used`}
              unit={item.unit}
              value={count}
              onChange={setCount}
              min={0.5}
            />
          )}
          {fromPlan && !item && (
            <Field id="health-cost-more" label="What it cost" hint="Only if it was bought for this">
              {(a11y) => <MoneyInput {...a11y} value={costKobo} onChange={(k) => setCostKobo(k)} placeholder="0" />}
            </Field>
          )}
          {fromPlan && !item && cost > 0 && (
            <Segmented
              label="Paid"
              className="w-full"
              value={paid === "later" ? "later" : "paid"}
              onChange={(v) =>
                setPaid(v === "later" ? "later" : usualPaid && usualPaid !== "later" ? usualPaid : "cash")
              }
              options={[
                { value: "paid", label: "Paid already" },
                { value: "later", label: "Still owed" },
              ]}
            />
          )}
          {kind === "vet-visit" && (
            <Field id="health-vet" label="The vet or clinic" hint="Optional">
              {(a11y) => <Input {...a11y} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
          )}
          {!(fromPlan && when === "other") && (
            <Field id="health-date" label={kind === "vet-visit" ? "The day the vet came" : "The day it was given"}>
              {(a11y) => (
                <Input
                  {...a11y}
                  type="date"
                  value={date}
                  min={placedOn}
                  max={today}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                />
              )}
            </Field>
          )}
          {kind !== "vet-visit" && (
            <Field id="health-notes-more" label="Notes" hint="Optional">
              {(a11y) => <Input {...a11y} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
            </Field>
          )}
        </MoreDetail>
      </div>
    </Question>
  );
}
