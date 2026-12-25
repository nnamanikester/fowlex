"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { MoneyInput } from "@/components/ui/money-input";
import type { Pricing } from "@/lib/contracts/rules";
import { type PriceOption, priceLabel } from "@/lib/shop/prices";
import { cn } from "@/lib/utils";

/*
 * What Sell now and a new order share (docs/flows.md, "Selling"): the words for what's sold, the
 * answers kept on this phone to choose them next time, and the price of a bird.
 */

/** Birds, trays of eggs, day-old chicks, or birds and eggs together. */
export type Goods = "birds" | "eggs" | "chicks" | "both";

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;

/** "40 birds", "3 trays of eggs", "100 day-old chicks", "40 birds and 3 trays of eggs". */
export function goodsWords(goods: Goods, n: { birds: number; trays: number; chicks: number }) {
  return [
    (goods === "birds" || goods === "both") && count(n.birds, "bird"),
    (goods === "eggs" || goods === "both") && `${count(n.trays, "tray")} of eggs`,
    goods === "chicks" && count(n.chicks, "day-old chick"),
  ]
    .filter(Boolean)
    .join(" and ");
}

/** What was chosen last on this phone: a convenience, so a private window just goes without. */
export const kept = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not kept: chosen again next time.
  }
};

/** A contract's price for the customer on the day, when there is one (from `/api/sales/quote`). */
export type ContractPrice = { number: string; pricing: Pricing; priceKobo: number };

/**
 * The price of a bird: the contract's (it can't be changed), or one of the farm's prices a tap
 * each, or another typed in, per bird or per kg.
 */
export function BirdPrice({
  prices,
  contract,
  pricing,
  price,
  onPick,
  onPricing,
  onPrice,
  invalid,
}: {
  prices: PriceOption[];
  contract: ContractPrice | null;
  pricing: Pricing;
  price: number | null;
  onPick: (p: PriceOption) => void;
  onPricing: (p: Pricing) => void;
  onPrice: (kobo: number | null) => void;
  invalid?: boolean;
}) {
  if (contract)
    return (
      <p className="rounded-2xl bg-success-subtle px-4 py-3 text-lg text-fg">
        Their contract {contract.number} sets <strong className="num">{priceLabel(contract)}</strong>.
      </p>
    );
  const chosen = prices.find((p) => p.pricing === pricing && p.priceKobo === price);
  return (
    <div className="space-y-4">
      {prices.length > 0 && (
        <div role="radiogroup" aria-label="Your prices" className="grid gap-2">
          {prices.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={chosen?.id === p.id}
              onClick={() => onPick(p)}
              className={cn(
                "focus-ring flex min-h-14 items-center justify-between gap-3 rounded-2xl border px-4 text-left text-lg transition-colors",
                chosen?.id === p.id
                  ? "border-brand bg-brand-subtle text-fg"
                  : "border-line-strong bg-surface text-fg hover:border-fg-subtle",
              )}
            >
              <span className="font-semibold">{p.name}</span>
              <span className="num text-fg-muted">{priceLabel(p)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-base font-semibold text-fg">{prices.length ? "Or another price" : "The price"}</span>
          <PricingSwitch value={pricing} onChange={onPricing} />
        </div>
        <Field id="birdPrice" label={pricing === "perKg" ? "Price a kg" : "Price a bird"}>
          {(a11y) => (
            <MoneyInput
              {...a11y}
              group
              // One of the list is shown chosen above; the box is for another.
              value={chosen ? null : price}
              onChange={onPrice}
              aria-invalid={invalid || undefined}
              placeholder="0"
              className="h-14 text-2xl font-semibold sm:text-2xl"
            />
          )}
        </Field>
      </div>
    </div>
  );
}

/** Naira on the number pad, labelled, for a price or a charge. */
export function MoneyField({
  id,
  label,
  hint,
  value,
  onChange,
  invalid,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number | null;
  onChange: (kobo: number | null) => void;
  invalid?: boolean;
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      {(a11y) => (
        <MoneyInput
          {...a11y}
          group
          value={value}
          onChange={onChange}
          aria-invalid={invalid || undefined}
          placeholder="0"
        />
      )}
    </Field>
  );
}

/** Per bird or per kg: two halves of one switch. */
export function PricingSwitch({ value, onChange }: { value: Pricing; onChange: (p: Pricing) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Priced"
      className="grid grid-cols-2 rounded-xl border border-line bg-surface-subtle p-1 text-sm font-semibold"
    >
      {(
        [
          ["perBird", "Per bird"],
          ["perKg", "Per kg"],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "focus-ring min-h-9 whitespace-nowrap rounded-lg px-4 transition-colors",
            value === v ? "bg-surface text-fg-heading shadow-card" : "text-fg-muted hover:text-fg",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
