"use client";

import * as React from "react";
import Link from "next/link";
import { ShoppingCart, TriangleAlert } from "lucide-react";

import { Panel } from "@/components/kit";
import { Button, buttonClasses } from "@/components/ui/button";
import { formatRange } from "@/lib/dates";
import type { ItemView } from "@/lib/inventory/items";
import { quantity } from "@/lib/inventory/rules";

const day = (d: string) => formatRange({ from: d, to: d });

/** What a short item needs bought: the units used beyond what came in, and since when. */
export const shortfall = (i: Pick<ItemView, "onHand" | "unit" | "shortSince">) =>
  `${quantity(-i.onHand, i.unit)} used${i.shortSince ? ` since ${day(i.shortSince)}` : ""} that ${-i.onHand === 1 ? "was" : "were"} never bought.`;

/**
 * Things the logs used that the store never had: each says how much, and records its purchase in
 * a tap (Buy more, filled in with the amount and the day it ran short), so the stock comes right and
 * what it cost goes into spending and onto the batches that used it. Nothing when there are none.
 * `onRecord` opens the purchase here; without it, each links to its item (or just says so, when
 * this person can't record spending).
 */
export function UsedNotBought({
  items,
  onRecord,
  linked = false,
}: {
  items: ItemView[];
  onRecord?: (item: ItemView) => void;
  /** Link each to its item page, to buy there. */
  linked?: boolean;
}) {
  const short = items.filter((i) => !i.archived && i.onHand < 0);
  if (!short.length) return null;
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <TriangleAlert className="size-4 text-warning-fg" aria-hidden /> Used but never bought
        </span>
      }
      description={
        onRecord || linked
          ? "Record what was bought and what it cost, so the stock is right and the cost counts."
          : "An owner or manager can record what was bought and what it cost."
      }
      flush
    >
      <ul className="divide-y divide-line">
        {short.map((i) =>
          linked ? (
            <li key={i.id}>
              {/* The whole row opens the purchase, and says so: a button-looking action on it. */}
              <Link
                href={`/inventory/${i.id}?buy=1`}
                aria-label={`Record the purchase of ${i.name}`}
                className="focus-ring group flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
              >
                <Line item={i} />
                <span aria-hidden className={buttonClasses({ size: "sm", className: "group-hover:opacity-90" })}>
                  <ShoppingCart /> Record the purchase
                </span>
              </Link>
            </li>
          ) : (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Line item={i} />
              {onRecord && (
                <Button size="sm" onClick={() => onRecord(i)} aria-label={`Record the purchase of ${i.name}`}>
                  <ShoppingCart /> Record the purchase
                </Button>
              )}
            </li>
          ),
        )}
      </ul>
    </Panel>
  );
}

function Line({ item }: { item: ItemView }) {
  return (
    <span className="min-w-0 flex-1 space-y-1">
      <span className="block font-semibold text-fg">{item.name}</span>
      <span className="block text-sm text-fg-muted">{shortfall(item)}</span>
    </span>
  );
}

/** Buy more, filled in to put a short item right: the amount missing, bought the day it ran short. */
export const recordPurchase = (i: Pick<ItemView, "id" | "onHand" | "shortSince">) => ({
  kind: "stock" as const,
  itemId: i.id,
  quantity: Math.round(-i.onHand * 1000) / 1000,
  date: i.shortSince ?? undefined,
});
