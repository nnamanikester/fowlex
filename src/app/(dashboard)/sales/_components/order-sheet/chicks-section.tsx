"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";

import type { OrderSheetState } from "./use-order-sheet";
/** Day-old chicks: how many and the price a chick. */
export function ChicksSection({ s }: { s: OrderSheetState }) {
  const { chicks, setChicks, chickPrice, setChickPrice, action, chicksInStock } = s;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-fg">Day-old chicks</h3>
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-line p-3">
        <Field
          id="chickLines.0.chicks"
          label="Chicks"
          error={action.fieldError("chickLines.0.chicks") ?? action.fieldError("chickLines")}
          hint={`${chicksInStock.toLocaleString("en-NG")} in stock`}
        >
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              className="num"
              placeholder="100"
              value={chicks}
              onChange={(e) => setChicks(e.target.value.replace(/\D/g, "").slice(0, 7))}
            />
          )}
        </Field>
        <Field id="chickLines.0.priceKobo" label="Price a chick" error={action.fieldError("chickLines.0.priceKobo")}>
          {(a11y) => <MoneyInput {...a11y} value={chickPrice} onChange={setChickPrice} placeholder="600.00" />}
        </Field>
      </div>
    </section>
  );
}
