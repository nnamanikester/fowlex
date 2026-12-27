"use client";

import * as React from "react";
import { SlidersHorizontal } from "lucide-react";

import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";

/** Next charge between two days, monthly revenue between two amounts, a deal, a card. */
export function MoreFilters({
  filters,
  onApply,
}: {
  filters: Record<string, string>;
  onApply: (f: Record<string, string | undefined>) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ from: "", to: "", min: "", max: "", deal: "", card: "" });
  const count = ["from", "to", "min", "max", "deal", "card"].filter((k) => filters[k]).length;
  // Opening starts from the filters on now.
  const toggle = (o: boolean) => {
    if (o)
      setV({
        from: filters.from ?? "",
        to: filters.to ?? "",
        min: filters.min ?? "",
        max: filters.max ?? "",
        deal: filters.deal ?? "",
        card: filters.card ?? "",
      });
    setOpen(o);
  };
  return (
    <Popover
      open={open}
      onOpenChange={toggle}
      label="More filters"
      className="w-80 p-4"
      anchor={
        <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => toggle(!open)}>
          <SlidersHorizontal aria-hidden /> More{count ? ` (${count})` : ""}
        </Button>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x || undefined])));
          setOpen(false);
        }}
      >
        <p className="text-xs font-semibold text-fg-muted">Next charge</p>
        <div className="grid grid-cols-2 gap-2">
          <Field id="f-from" label="From">
            {(a) => <Input {...a} type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} />}
          </Field>
          <Field id="f-to" label="To">
            {(a) => <Input {...a} type="date" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} />}
          </Field>
        </div>
        <p className="text-xs font-semibold text-fg-muted">A month (₦)</p>
        <div className="grid grid-cols-2 gap-2">
          <Field id="f-min" label="At least">
            {(a) => (
              <Input
                {...a}
                inputMode="numeric"
                value={v.min}
                onChange={(e) => setV({ ...v, min: e.target.value.replace(/\D/g, "") })}
              />
            )}
          </Field>
          <Field id="f-max" label="At most">
            {(a) => (
              <Input
                {...a}
                inputMode="numeric"
                value={v.max}
                onChange={(e) => setV({ ...v, max: e.target.value.replace(/\D/g, "") })}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {(
            [
              ["deal", "Deal", "With a deal", "No deal"],
              ["card", "Card", "On file", "None"],
            ] as const
          ).map(([k, label, yes, no]) => (
            <label key={k} className="space-y-1">
              <span className="block text-sm font-semibold text-fg">{label}</span>
              <select
                aria-label={label}
                value={v[k]}
                onChange={(e) => setV({ ...v, [k]: e.target.value })}
                className="h-10 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-fg"
              >
                <option value="">Any</option>
                <option value="yes">{yes}</option>
                <option value="no">{no}</option>
              </select>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => setV({ from: "", to: "", min: "", max: "", deal: "", card: "" })}
          >
            Reset
          </Button>
          <Button size="sm" type="submit">
            Apply
          </Button>
        </div>
      </form>
    </Popover>
  );
}
