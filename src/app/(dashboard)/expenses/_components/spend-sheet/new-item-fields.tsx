"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DecimalInput } from "@/components/ui/decimal-input";
import { type Category, CATEGORIES, CATEGORY_LABELS, type Unit, UNITS } from "@/lib/inventory/rules";

import { type NewItem } from "./helpers";

/** A stock item bought for the first time: made with the purchase. */
export function NewItemFields({
  index,
  value,
  onChange,
}: {
  index: number;
  value: NewItem;
  onChange: (v: NewItem) => void;
}) {
  const set = (change: Partial<NewItem>) => onChange({ ...value, ...change });
  return (
    <div className="space-y-2 rounded-lg bg-surface-subtle p-3">
      <Field id={`newItem.${index}`} label="New item's name">
        {(a11y) => (
          <Input
            {...a11y}
            value={value.name}
            maxLength={60}
            placeholder="Starter feed"
            onChange={(e) => set({ name: e.target.value })}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field id={`newItem.${index}.category`} label="Kind">
          {(a11y) => (
            <Select
              {...a11y}
              value={value.category}
              onChange={(e) => {
                const category = e.target.value as Category;
                set({ category, unitKg: category === "feed" && value.unit !== "kg" ? (value.unitKg ?? 25) : null });
              }}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id={`newItem.${index}.unit`} label="Counted in">
          {(a11y) => (
            <Select
              {...a11y}
              value={value.unit}
              onChange={(e) => {
                const unit = e.target.value as Unit;
                set({
                  unit,
                  unitKg: unit === "kg" ? null : value.category === "feed" ? (value.unitKg ?? 25) : value.unitKg,
                });
              }}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {value.category === "feed" && value.unit !== "kg" && (
        <Field id={`newItem.${index}.unitKg`} label={`Kg per ${value.unit}`}>
          {(a11y) => (
            <DecimalInput {...a11y} className="num" value={value.unitKg} onValueChange={(unitKg) => set({ unitKg })} />
          )}
        </Field>
      )}
    </div>
  );
}
