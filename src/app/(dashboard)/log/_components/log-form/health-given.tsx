"use client";

import { Plus, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { formatRange } from "@/lib/dates";
import { needsAttention } from "@/lib/health/rules";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { cn } from "@/lib/utils";
import { decimalText } from "@/lib/numbers";

import { type SupplyStock } from "./types";

/** Any other vaccine or medicine given, typed by name: optional from stock. */
export type Given = { product: string; kind: "vaccination" | "medication"; itemId: string; quantity: string };

/**
 * Vaccines and medicine given on the day (or week) logged. Doses due or overdue are ticks; anything
 * else is typed by name. Each goes on the batch's health record, taken from stock when an item is
 * chosen. Always shown, so a log can record any of them.
 */
export function HealthGiven({
  due,
  stock,
  ticked,
  onChange,
  others,
  onOthers,
  names,
}: {
  due: ReturnType<typeof needsAttention>;
  stock: SupplyStock[];
  ticked: Record<string, { itemId: string; quantity: string }>;
  onChange: (next: Record<string, { itemId: string; quantity: string }>) => void;
  others: Given[];
  onOthers: (next: Given[]) => void;
  /** Vaccines from the schedule, suggested as you type. */
  names: string[];
}) {
  const vaccines = stock.filter((i) => i.category === "vaccine");
  const toggle = (key: string) => {
    const next = { ...ticked };
    if (next[key]) delete next[key];
    else
      next[key] = { itemId: vaccines.length === 1 ? vaccines[0].id : "", quantity: vaccines.length === 1 ? "1" : "" };
    onChange(next);
  };
  const edit = (i: number, patch: Partial<Given>) => onOthers(others.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-fg">Vaccines and medicine</h2>
        <p className="text-sm text-fg-muted">
          {due.length ? "Tick the doses given, and add anything else. " : "None due. Add any given. "}
          Each goes on the batch&apos;s health record.
        </p>
      </div>
      {due.length > 0 && (
        <ul className="space-y-2">
          {due.map((d) => {
            const on = ticked[d.key];
            return (
              <li
                key={d.key}
                className={cn("rounded-xl border p-3", on ? "border-brand bg-brand-subtle" : "border-line bg-surface")}
              >
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={!!on}
                    onChange={() => toggle(d.key)}
                    className="focus-ring mt-0.5 size-5 shrink-0 accent-[rgb(var(--brand))]"
                  />
                  <span className="min-w-0 space-y-0.5">
                    <span className="block font-semibold text-fg">{d.vaccine} given</span>
                    <span className="block text-xs text-fg-muted">
                      {d.disease} · {d.route.toLowerCase()} · {d.state === "overdue" ? "overdue since" : "due"}{" "}
                      {formatRange({ from: d.dueOn, to: d.dueOn })}
                    </span>
                  </span>
                </label>
                {on && vaccines.length > 0 && (
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)_7rem] gap-2 pl-8">
                    <Select
                      aria-label={`${d.vaccine} from stock`}
                      value={on.itemId}
                      onChange={(e) => onChange({ ...ticked, [d.key]: { ...on, itemId: e.target.value } })}
                    >
                      {vaccines.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} ({quantity(i.onHand, i.unit as Unit)} left)
                        </option>
                      ))}
                    </Select>
                    {on.itemId && (
                      <Input
                        aria-label={`${d.vaccine} used`}
                        inputMode="decimal"
                        className="num"
                        value={on.quantity}
                        placeholder="1"
                        onChange={(e) =>
                          onChange({
                            ...ticked,
                            [d.key]: { ...on, quantity: decimalText(e.target.value).slice(0, 8) },
                          })
                        }
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <datalist id="health-names">
        {[...new Set([...names, ...stock.map((i) => i.name)])].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {others.map((o, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-line bg-surface p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <Input
              aria-label={`Given ${i + 1}`}
              list="health-names"
              placeholder="What was given, like Gumboro or Amprolium"
              maxLength={120}
              value={o.product}
              onChange={(e) => edit(i, { product: e.target.value })}
            />
            <button
              type="button"
              aria-label={`Remove given ${i + 1}`}
              onClick={() => onOthers(others.filter((_, j) => j !== i))}
              className="focus-ring grid size-11 place-items-center rounded-lg text-fg-subtle hover:bg-surface-subtle hover:text-fg"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <Segmented
            label={`Given ${i + 1} is`}
            size="sm"
            value={o.kind}
            onChange={(kind) => edit(i, { kind })}
            options={[
              { value: "vaccination", label: "Vaccine" },
              { value: "medication", label: "Medicine" },
            ]}
          />
          {stock.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
              <Select
                aria-label={`Given ${i + 1} from stock`}
                value={o.itemId}
                onChange={(e) => {
                  const item = stock.find((x) => x.id === e.target.value);
                  edit(i, {
                    itemId: e.target.value,
                    // Chosen from stock: its name and kind fill in.
                    ...(item && !o.product.trim() && { product: item.name }),
                    ...(item && { kind: item.category === "medication" ? "medication" : "vaccination" }),
                    ...(item && !o.quantity && { quantity: "1" }),
                  });
                }}
              >
                {stock.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({quantity(x.onHand, x.unit as Unit)} left)
                  </option>
                ))}
              </Select>
              {o.itemId && (
                <Input
                  aria-label={`Given ${i + 1} used`}
                  inputMode="decimal"
                  className="num"
                  placeholder="1"
                  value={o.quantity}
                  onChange={(e) => edit(i, { quantity: decimalText(e.target.value).slice(0, 8) })}
                />
              )}
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => onOthers([...others, { product: "", kind: "vaccination", itemId: "", quantity: "" }])}
        className="focus-ring inline-flex items-center gap-2 rounded text-sm font-semibold text-brand-fg"
      >
        <Plus className="size-4" aria-hidden /> Add a vaccine or medicine given
      </button>
    </section>
  );
}
