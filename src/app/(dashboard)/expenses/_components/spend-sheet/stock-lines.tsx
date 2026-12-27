"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { lineTotal } from "@/lib/expenses/rules";
import type { ItemView } from "@/lib/inventory/items";
import { quantity as formatQuantity } from "@/lib/inventory/rules";
import { formatNaira } from "@/lib/money";
import { decimalText } from "@/lib/numbers";

import { NEW, type Row, freshItem } from "./helpers";
import { NewItemFields } from "./new-item-fields";

/** What was bought: a line per item, and the delivery. */
export function StockLines({
  rows,
  setRows,
  setRow,
  active,
  error,
  deliveryKobo,
  setDeliveryKobo,
}: {
  rows: Row[];
  setRows: React.Dispatch<React.SetStateAction<Row[]>>;
  setRow: (key: number, change: Partial<Row>) => void;
  active: ItemView[];
  error: (field: string) => string | undefined;
  deliveryKobo: number | null;
  setDeliveryKobo: (v: number | null) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="mb-1 text-sm font-semibold text-fg">What was bought</legend>
      {rows.map((r, i) => {
        const known = r.newItem ? null : active.find((x) => x.id === r.itemId);
        const unit = r.newItem?.unit ?? known?.unit;
        const q = Number(r.quantity);
        return (
          <div key={r.key} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-end gap-2">
              <Field id={`lines.${i}`} label="Item" error={error(`lines.${i}`)}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    value={r.newItem ? NEW : r.itemId}
                    onChange={(e) => {
                      if (e.target.value === NEW) return setRow(r.key, { itemId: "", newItem: freshItem() });
                      const chosen = active.find((x) => x.id === e.target.value);
                      setRow(r.key, {
                        itemId: e.target.value,
                        newItem: null,
                        unitCostKobo: r.unitCostKobo ?? chosen?.lastBought?.unitCostKobo ?? chosen?.avgCostKobo ?? null,
                      });
                    }}
                  >
                    {active.length > 0 && <option value="">Choose an item</option>}
                    {active.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                    <option value={NEW}>+ New item</option>
                  </Select>
                )}
              </Field>
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${known?.name ?? (r.newItem?.name || "this line")}`}
                  onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                  className="focus-ring mb-1 grid size-10 shrink-0 place-items-center rounded-lg text-fg-subtle hover:text-danger-fg"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              )}
            </div>
            {r.newItem && (
              <NewItemFields index={i} value={r.newItem} onChange={(newItem) => setRow(r.key, { newItem })} />
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field id={`quantity.${i}`} label={unit ? `How many ${unit}s` : "How many"}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    className="num"
                    value={r.quantity}
                    onChange={(e) => setRow(r.key, { quantity: decimalText(e.target.value) })}
                  />
                )}
              </Field>
              <Field id={`unitCost.${i}`} label={unit ? `Price per ${unit}` : "Price for one"}>
                {(a11y) => (
                  <MoneyInput {...a11y} value={r.unitCostKobo} onChange={(k) => setRow(r.key, { unitCostKobo: k })} />
                )}
              </Field>
            </div>
            {unit && q > 0 && r.unitCostKobo !== null && (
              <p className="num text-right text-xs text-fg-muted">
                {formatQuantity(q, unit)} × {formatNaira(r.unitCostKobo)} ={" "}
                <strong className="text-fg">
                  {formatNaira(lineTotal({ quantity: q, unitCostKobo: r.unitCostKobo }))}
                </strong>
              </p>
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          setRows((list) => [
            ...list,
            {
              key: Date.now(),
              itemId: "",
              newItem: active.length ? null : freshItem(),
              quantity: "",
              unitCostKobo: null,
            },
          ])
        }
      >
        <Plus /> Add another item
      </Button>
      <Field id="deliveryKobo" label="Delivery" error={error("deliveryKobo")} hint="Optional">
        {(a11y) => <MoneyInput {...a11y} value={deliveryKobo} onChange={setDeliveryKobo} placeholder="0.00" />}
      </Field>
    </fieldset>
  );
}
