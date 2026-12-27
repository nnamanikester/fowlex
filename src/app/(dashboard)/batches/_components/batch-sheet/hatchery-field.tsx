"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

import { type FieldsProps, OTHER } from "./helpers";

/** The hatchery: a saved supplier, or a name typed in. */
export function HatcheryField({
  v,
  form,
  error,
  hatcheries,
  otherHatchery,
  setOtherHatchery,
}: Pick<FieldsProps, "v" | "form" | "error"> & {
  hatcheries: { id: string; name: string; chicks: boolean }[];
  otherHatchery: boolean;
  setOtherHatchery: (v: boolean) => void;
}) {
  return (
    <Field id="supplierId" label="Hatchery" error={error("supplierId") ?? error("supplierName")} hint="Optional">
      {(a11y) =>
        hatcheries.length ? (
          <Select
            {...a11y}
            value={v.supplierId ?? (otherHatchery ? OTHER : "")}
            onChange={(e) => {
              const id = e.target.value;
              const chosen = hatcheries.find((h) => h.id === id);
              setOtherHatchery(id === OTHER);
              void form.setValues({
                ...v,
                supplierId: chosen ? chosen.id : null,
                supplierName: chosen ? chosen.name : id === OTHER ? v.supplierName : "",
              });
            }}
          >
            <option value="">Not saying</option>
            {[...hatcheries]
              .sort((a, b) => Number(b.chicks) - Number(a.chicks) || a.name.localeCompare(b.name))
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            <option value={OTHER}>Someone else…</option>
          </Select>
        ) : (
          <Input {...a11y} {...form.getFieldProps("supplierName")} placeholder="Amo Byng" maxLength={80} />
        )
      }
    </Field>
  );
}
