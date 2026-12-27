"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { PER_UNIT } from "@/lib/contracts/rules";
import { formatNaira } from "@/lib/money";

import type { OrderSheetState } from "./use-order-sheet";
/** The birds' price: from the contract, or set for this order. */
export function PriceSection({ s }: { s: OrderSheetState }) {
  const { customer, pricing, setPricing, price, setPrice, submitted, action, quote, locked } = s;
  return (
    <section className="space-y-3 rounded-xl border border-line p-4">
      <h3 className="text-sm font-semibold text-fg">Price</h3>
      {locked && quote?.contract ? (
        <p className="rounded-lg bg-success-subtle px-3 py-2 text-sm text-fg">
          From their contract <strong>{quote.contract.number}</strong>:{" "}
          <strong className="num">
            {formatNaira(quote.priceKobo!)} {PER_UNIT[quote.pricing]}
          </strong>
        </p>
      ) : (
        <>
          <Segmented
            label="Priced"
            className="w-full"
            value={pricing}
            onChange={setPricing}
            options={[
              { value: "perKg", label: "Per kg" },
              { value: "perBird", label: "Per bird" },
            ]}
          />
          <Field
            id="price"
            label={`Price ${PER_UNIT[pricing]}`}
            error={submitted && !price ? "Enter the price." : action.fieldError("lines.0.priceKobo")}
            hint={
              customer && !quote?.contract ? "No contract runs on this day: set the price for this order." : undefined
            }
          >
            {(a11y) => <MoneyInput {...a11y} value={price} onChange={setPrice} placeholder="3,200.00" />}
          </Field>
        </>
      )}
    </section>
  );
}
