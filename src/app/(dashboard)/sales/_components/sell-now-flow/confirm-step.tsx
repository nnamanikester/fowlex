"use client";

import * as React from "react";

import { MoneyField } from "../sale-parts";
import { ConfirmSentence, MoreDetail, Question } from "@/components/flow";
import { Field } from "@/components/auth";
import { Input, Textarea } from "@/components/ui/input";
import { priceLabel } from "@/lib/shop/prices";
import { cn } from "@/lib/utils";

import type { SellNowState } from "./use-sell-now";

/** "Is this right?": the sale in one sentence, with More detail. */
export function ConfirmStep({
  s,
  birdPrice,
  trayField,
  chickField,
  floorNote,
}: {
  s: SellNowState;
  birdPrice: React.ReactNode;
  trayField: React.ReactNode;
  chickField: React.ReactNode;
  floorNote: React.ReactNode;
}) {
  const {
    sellBirds,
    sellEggs,
    sellChicks,
    batchId,
    setBatchId,
    customer,
    contact,
    setContact,
    deliveryKobo,
    setDeliveryKobo,
    discountKobo,
    setDiscountKobo,
    notes,
    setNotes,
    detail,
    setDetail,
    askPrice,
    tried,
    birdPricing,
    price,
    subtotal,
    below,
    sentence,
    batches,
  } = s;
  return (
    <Question title="Is this right?">
      <div className="space-y-4">
        <ConfirmSentence>{sentence}</ConfirmSentence>
        {below && floorNote}
        <MoreDetail open={detail} onOpenChange={setDetail}>
          {sellBirds && batches.length > 1 && (
            <fieldset className="min-w-0 space-y-2">
              <legend className="text-sm font-semibold text-fg">From batch</legend>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "", label: "The oldest first" },
                  ...batches.map((b) => ({
                    id: b.id,
                    label: `${b.code} · ${b.free.toLocaleString("en-NG")} free`,
                  })),
                ].map((b) => (
                  <button
                    key={b.id || "oldest"}
                    type="button"
                    aria-pressed={batchId === b.id}
                    onClick={() => setBatchId(b.id)}
                    className={cn(
                      "focus-ring min-h-11 rounded-full border px-4 text-sm font-semibold",
                      batchId === b.id
                        ? "border-brand bg-brand-subtle text-brand-fg"
                        : "border-line bg-surface text-fg-muted",
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {!askPrice && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-fg">
                The price
                {sellBirds && price ? (
                  <span className="font-normal text-fg-muted">
                    {" "}
                    · {priceLabel({ pricing: birdPricing, priceKobo: price })}
                  </span>
                ) : null}
              </p>
              {sellBirds && birdPrice}
              {sellEggs && trayField}
              {sellChicks && chickField}
            </div>
          )}
          {!customer && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="buyerName" label="Their name" hint="Optional">
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={contact.name}
                    maxLength={80}
                    autoComplete="off"
                    onChange={(e) => setContact((w) => ({ ...w, name: e.target.value }))}
                  />
                )}
              </Field>
              <Field id="buyerPhone" label="Their phone" hint="Optional: finds them next time">
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="0803 123 4567"
                    value={contact.phone}
                    onChange={(e) => setContact((w) => ({ ...w, phone: e.target.value }))}
                  />
                )}
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <MoneyField
              id="deliveryKobo"
              label="Delivery charge"
              hint="What they pay for delivery, if anything"
              value={deliveryKobo}
              onChange={setDeliveryKobo}
            />
            <MoneyField
              id="discountKobo"
              label="Discount"
              hint="Taken off what they pay"
              value={discountKobo}
              onChange={setDiscountKobo}
              invalid={tried && (discountKobo ?? 0) > subtotal}
            />
          </div>
          <Field id="notes" label="Notes" hint="Optional">
            {(a11y) => (
              <Textarea {...a11y} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            )}
          </Field>
        </MoreDetail>
      </div>
    </Question>
  );
}
