"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { FarmField, useFarmChoice } from "@/components/farm-choice";
import { formatAge } from "@/lib/batches/rules";
import type { HouseView } from "@/lib/houses/service";

import { type FieldsProps, n } from "./helpers";

/** Which farm (while every farm is in view), which house, and the day they went in. */
export function WhereAndWhen({
  asks,
  choice,
  pickFarm,
  farmError,
  form,
  error,
  usable,
  age,
}: Pick<FieldsProps, "form" | "error"> & {
  asks: boolean;
  choice: ReturnType<typeof useFarmChoice>;
  pickFarm: (farmId: string) => void;
  farmError: string | undefined;
  usable: HouseView[];
  age: number | null;
}) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Where and when</legend>
      {asks && (
        <FarmField
          value={choice.farmId}
          onChange={pickFarm}
          error={farmError ?? (form.submitCount > 0 ? choice.missing : undefined)}
        />
      )}
      <Field
        id="houseId"
        label="House"
        error={error("houseId")}
        hint={asks && choice.farmId && !usable.length ? "This farm has no houses yet." : undefined}
      >
        {(a11y) => (
          <Select {...a11y} {...form.getFieldProps("houseId")}>
            {usable.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} — {n(h.occupied)} of {n(h.capacity)} in use
                {h.status === "maintenance" ? " (maintenance)" : h.status === "retired" ? " (retired)" : ""}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        id="placedOn"
        label="Placed on"
        error={error("placedOn")}
        hint={
          age === null ? undefined : age < 0 ? (
            <>
              Planned: arrives in {-age} day{age === -1 ? "" : "s"}.
            </>
          ) : (
            <>{formatAge(age)} today.</>
          )
        }
      >
        {(a11y) => <Input {...a11y} {...form.getFieldProps("placedOn")} type="date" />}
      </Field>
    </fieldset>
  );
}
