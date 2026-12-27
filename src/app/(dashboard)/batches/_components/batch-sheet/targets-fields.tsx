"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { formatRange } from "@/lib/dates";

import { type FieldsProps, type WeeksField } from "./helpers";
/** When a broiler sells, or when a layer starts and stops laying, and the chicks' age. */
export function TargetsFields({
  v,
  form,
  error,
  numberField,
  weeksField,
  layer,
  layOn,
  layEnds,
  sellOn,
}: FieldsProps & {
  weeksField: WeeksField;
  layer: boolean;
  layOn: string | null;
  layEnds: string | null;
  sellOn: string | null;
}) {
  const day = (d: string) => formatRange({ from: d, to: d });
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Targets</legend>
      {layer ? (
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="pointOfLayAgeDays"
            label="Start laying at (weeks old)"
            error={error("pointOfLayAgeDays")}
            hint={layOn ? <>Point of lay {day(layOn)}</> : undefined}
          >
            {(a11y) => <DecimalInput {...a11y} {...weeksField("pointOfLayAgeDays", 7)} />}
          </Field>
          <Field
            id="layWeeks"
            label="Laying for (weeks)"
            error={error("layWeeks")}
            hint={layEnds ? <>Until {day(layEnds)}</> : undefined}
          >
            {(a11y) => <DecimalInput {...a11y} {...weeksField("layWeeks", 1)} />}
          </Field>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="targetSellAgeDays"
            label="Sell at (days)"
            error={error("targetSellAgeDays")}
            hint={
              sellOn && Number.isSafeInteger(v.targetSellAgeDays) ? (
                <>
                  {Math.round((v.targetSellAgeDays / 7) * 10) / 10} weeks · {formatRange({ from: sellOn, to: sellOn })}
                </>
              ) : undefined
            }
          >
            {(a11y) => <Input {...a11y} {...numberField("targetSellAgeDays")} />}
          </Field>
          <Field id="targetWeightGrams" label="Target weight (kg)" error={error("targetWeightGrams")}>
            {(a11y) => (
              <DecimalInput
                {...a11y}
                name="targetWeightGrams"
                className="num"
                value={Number.isFinite(v.targetWeightGrams) ? v.targetWeightGrams / 1000 : null}
                onBlur={form.handleBlur}
                onValueChange={(n) =>
                  void form.setFieldValue("targetWeightGrams", n === null ? Number.NaN : Math.round(n * 1000))
                }
              />
            )}
          </Field>
        </div>
      )}
      <details className="group rounded-xl border border-line px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-fg-muted">Chicks older than a day?</summary>
        <div className="pt-3">
          <Field
            id="ageAtPlacementDays"
            label="Age when placed (days)"
            error={error("ageAtPlacementDays")}
            hint="0 for day-old chicks. Ages and targets count from this."
          >
            {(a11y) => <Input {...a11y} {...numberField("ageAtPlacementDays")} />}
          </Field>
        </div>
      </details>
    </fieldset>
  );
}
