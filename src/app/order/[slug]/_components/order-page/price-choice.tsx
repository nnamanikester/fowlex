"use client";

import { type PriceOption, priceEstimate, priceLabel } from "@/lib/shop/prices";
import { cn } from "@/lib/utils";

import { formatNaira } from "./helpers";

/** One of the farm's prices, as a card to choose: its name, the price and what a bird comes to. */
export function PriceChoice({
  price,
  weightGrams,
  checked,
  onClick,
}: {
  price: PriceOption;
  weightGrams: number;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        "focus-ring flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors",
        checked ? "border-charcoal bg-charcoal text-white" : "border-line bg-surface text-fg hover:border-line-strong",
      )}
    >
      <span className="min-w-0 space-y-0.5">
        <span className="block font-semibold">{price.name}</span>
        <span className={cn("num block text-xs", checked ? "text-white/70" : "text-fg-muted")}>
          {price.pricing === "perKg"
            ? `About ${formatNaira(priceEstimate(price, 1, weightGrams))} a bird, weighed on the day`
            : "A set price for each bird"}
        </span>
      </span>
      <span className="num shrink-0 text-lg font-bold">{priceLabel(price)}</span>
    </button>
  );
}
