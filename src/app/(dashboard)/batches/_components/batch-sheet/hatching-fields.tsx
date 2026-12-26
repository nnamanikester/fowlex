"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { MATING, hensPerCock } from "@/lib/batches/rules";

import { type FieldsProps } from "./helpers";

/** A layer flock kept with cocks, so its eggs can be set to hatch. */
export function HatchingFields({ v, form, error, numberField }: FieldsProps) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Hatching</legend>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <p id="breeder-label" className="text-sm font-semibold text-fg">
            Breeder flock
          </p>
          <p className="text-sm text-fg-muted">Kept with cocks, so their eggs can be set to hatch.</p>
        </div>
        <ToggleSwitch
          ariaLabel="Kept with cocks for hatching"
          checked={v.breeder}
          onChange={(on) => {
            void form.setFieldValue("breeder", on);
            if (on && !v.cocks) void form.setFieldValue("cocks", Number.NaN);
          }}
        />
      </div>
      {v.breeder && (
        <Field
          id="cocks"
          label="Cocks with the hens"
          error={error("cocks")}
          hint={
            Number.isFinite(v.cocks) && v.cocks > 0 && Number.isFinite(v.delivered)
              ? `1 cock to ${hensPerCock(v.delivered, v.cocks)} hens. About 1 to ${MATING.hensPerCock} is right.`
              : `About 1 cock to ${MATING.hensPerCock} hens. Chicks delivered count the hens.`
          }
        >
          {(a11y) => <Input {...a11y} {...numberField("cocks")} placeholder="100" />}
        </Field>
      )}
      {/* Cocks are bought with the hens: their cost goes into the same expense. */}
      {v.breeder && (
        <Field
          id="pricePerCockKobo"
          label="Price per cock"
          error={error("pricePerCockKobo")}
          hint="0 if they came free"
        >
          {(a11y) => (
            <MoneyInput
              {...a11y}
              value={Number.isFinite(v.pricePerCockKobo) ? (v.pricePerCockKobo ?? null) : null}
              onChange={(kobo) => void form.setFieldValue("pricePerCockKobo", kobo ?? Number.NaN)}
              placeholder="4,500.00"
            />
          )}
        </Field>
      )}
    </fieldset>
  );
}
