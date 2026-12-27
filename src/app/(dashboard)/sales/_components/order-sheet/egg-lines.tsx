"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";

import type { OrderSheetState } from "./use-order-sheet";
import { nextKey } from "./helpers"; /** The eggs: trays at a price, a line a price. */
export function EggLines({ s }: { s: OrderSheetState }) {
  const { setEggRows, eggRows, action } = s;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-fg">Eggs</h3>
      {eggRows.map((r, i) => (
        <div key={r.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-xl border border-line p-3">
          <Field id={`eggLines.${i}.trays`} label="Trays of 30" error={action.fieldError(`eggLines.${i}.trays`)}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                placeholder="50"
                value={r.trays}
                onChange={(e) =>
                  setEggRows((list) =>
                    list.map((x) =>
                      x.key === r.key ? { ...x, trays: e.target.value.replace(/\D/g, "").slice(0, 7) } : x,
                    ),
                  )
                }
              />
            )}
          </Field>
          <Field
            id={`eggLines.${i}.priceKobo`}
            label="Price a tray"
            error={action.fieldError(`eggLines.${i}.priceKobo`)}
          >
            {(a11y) => (
              <MoneyInput
                {...a11y}
                value={r.priceKobo}
                onChange={(v) => setEggRows((list) => list.map((x) => (x.key === r.key ? { ...x, priceKobo: v } : x)))}
                placeholder="3,000.00"
              />
            )}
          </Field>
          {eggRows.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove eggs ${i + 1}`}
              onClick={() => setEggRows((list) => list.filter((x) => x.key !== r.key))}
            >
              <X />
            </Button>
          )}
        </div>
      ))}
      {action.fieldError("eggLines") && (
        <p role="alert" className="text-[13px] font-medium text-danger-fg">
          {action.fieldError("eggLines")}
        </p>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={eggRows.length >= 20}
        reason="That's the most lines on one order."
        onClick={() =>
          setEggRows((list) => [...list, { key: nextKey(), trays: "", priceKobo: list.at(-1)?.priceKobo ?? null }])
        }
      >
        <Plus /> Eggs at another price
      </Button>
    </section>
  );
}
