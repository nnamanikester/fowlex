"use client";

import * as React from "react";

import { type SupplyStock } from "../log-form";
import { Field } from "@/components/auth";
import { Count } from "@/components/flow";
import { BagLevel } from "@/components/ui/bag-level";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { bagPartWords } from "@/lib/logs/rules";

/**
 * A counter for each thing in the store: things in bags as full bags plus part of another (on the
 * bag, like feed), anything else in its own unit, each with what's in the store.
 */
export function StoreCounts({
  items,
  qty,
  onQty,
  part,
  onPart,
}: {
  items: SupplyStock[];
  qty: Record<string, number>;
  onQty: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  part: Record<string, number>;
  onPart: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}) {
  return (
    <>
      {items.map((item) =>
        item.unit === "bag" ? (
          // Bags: the full ones, then how much of another, judged on the bag like feed.
          <fieldset key={item.id} className="min-w-0 space-y-4">
            <legend className="text-lg font-semibold text-fg">{item.name}</legend>
            <Count
              id={`used-${item.id}`}
              label="Full bags used"
              unit="bag"
              hint={`${quantity(item.onHand, "bag")} in the store`}
              value={qty[item.id] ?? 0}
              onChange={(q) => onQty((u) => ({ ...u, [item.id]: q }))}
            />
            <Field id={`part-${item.id}`} label="And part of another bag?">
              {(a11y) => (
                <BagLevel
                  id={a11y.id}
                  label={`How much of another bag of ${item.name} was used?`}
                  value={part[item.id] ?? 0}
                  onChange={(p) => onPart((u) => ({ ...u, [item.id]: p }))}
                  describe={(p) => (p ? `${bagPartWords(p)} of a bag used` : "None of another bag")}
                  describedBy={a11y["aria-describedby"]}
                />
              )}
            </Field>
          </fieldset>
        ) : (
          <Count
            key={item.id}
            id={`used-${item.id}`}
            label={item.name}
            unit={item.unit}
            hint={`${quantity(item.onHand, item.unit as Unit)} in the store`}
            value={qty[item.id] ?? 0}
            onChange={(q) => onQty((u) => ({ ...u, [item.id]: q }))}
          />
        ),
      )}
    </>
  );
}
