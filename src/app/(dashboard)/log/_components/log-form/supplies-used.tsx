"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { type LogInput } from "@/lib/logs/rules";
import { decimalText } from "@/lib/numbers";

import { type SupplyStock } from "./types";

/**
 * Everything else used from stock that the farm logs every day (litter, fuel, disinfectant it chose
 * to log, and small equipment). Each comes off stock and is charged to the batch. Drugs and
 * vaccines go on the health record above; what's counted is shared from the counts.
 */
export function SuppliesUsed({
  stock,
  supplies,
  onChange,
  error,
  over,
}: {
  stock: SupplyStock[];
  supplies: LogInput["supplies"];
  onChange: (next: LogInput["supplies"]) => void;
  error?: string;
  /** " (all 7 days)" when the log covers a span. */
  over: string;
}) {
  const [rows, setRows] = React.useState(() => supplies.map((s) => ({ itemId: s.itemId, qty: String(s.quantity) })));
  // A different log loaded: its things used replace the rows.
  const [seen, setSeen] = React.useState(supplies);
  if (seen !== supplies && JSON.stringify(seen) !== JSON.stringify(supplies)) {
    setSeen(supplies);
    setRows(supplies.map((s) => ({ itemId: s.itemId, qty: String(s.quantity) })));
  }
  const commit = (next: { itemId: string; qty: string }[]) => {
    setRows(next);
    // Only empty rows drop out: one half filled in (a thing with no amount, or an amount with no
    // thing) stays, so the log says what's missing instead of quietly leaving it off.
    const clean = next
      .filter((r) => r.itemId || r.qty)
      .map((r) => ({ itemId: r.itemId, quantity: Number(r.qty) || 0 }));
    setSeen(clean);
    onChange(clean);
  };
  const item = (id: string) => stock.find((i) => i.id === id);
  if (!stock.length)
    return (
      <section className="space-y-1">
        <h2 className="text-sm font-semibold text-fg">Other things used</h2>
        <p className="text-sm text-fg-muted">
          Litter, fuel, disinfectant and the like are counted in the store, so they aren&apos;t logged here. To log one
          every day instead, open it in{" "}
          <Link href="/inventory" className="font-semibold text-brand-fg underline-offset-4 hover:underline">
            Inventory
          </Link>
          .
        </p>
      </section>
    );
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-fg">Other things used{over}</h2>
        <p className="text-sm text-fg-muted">What you log every day: each comes off stock, charged to this batch.</p>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-start gap-2">
          <Select
            aria-label={`Thing used ${i + 1}`}
            value={r.itemId}
            onChange={(e) => commit(rows.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}
          >
            <option value="">Choose from stock</option>
            {stock.map((s) => (
              <option key={s.id} value={s.id} disabled={rows.some((x, j) => j !== i && x.itemId === s.id)}>
                {s.name}
              </option>
            ))}
          </Select>
          <label className="block">
            <span className="sr-only">How much of thing {i + 1}</span>
            <Input
              inputMode="decimal"
              className="num"
              placeholder="0"
              value={r.qty}
              onChange={(e) =>
                commit(rows.map((x, j) => (j === i ? { ...x, qty: decimalText(e.target.value).slice(0, 9) } : x)))
              }
            />
            {item(r.itemId) && (
              <span className="mt-1 block text-xs text-fg-subtle">
                {item(r.itemId)!.unit}s · {quantity(item(r.itemId)!.onHand, item(r.itemId)!.unit as Unit)} left
              </span>
            )}
          </label>
          <button
            type="button"
            aria-label={`Remove thing used ${i + 1}`}
            onClick={() => commit(rows.filter((_, j) => j !== i))}
            className="focus-ring grid size-11 place-items-center rounded-lg text-fg-subtle hover:bg-surface-subtle hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      {error && <p className="text-[13px] font-medium text-danger-fg">{error}</p>}
      {rows.length < stock.length ? (
        <button
          type="button"
          onClick={() => setRows([...rows, { itemId: "", qty: "" }])}
          className="focus-ring inline-flex items-center gap-2 rounded text-sm font-semibold text-brand-fg"
        >
          <Plus className="size-4" aria-hidden /> Add something used
        </button>
      ) : (
        <p className="text-sm text-fg-muted">
          That&apos;s everything in the store. Something else used?{" "}
          <Link href="/inventory" className="font-semibold text-brand-fg underline-offset-4 hover:underline">
            Add it to the store
          </Link>{" "}
          and it can be logged here.
        </p>
      )}
    </section>
  );
}
