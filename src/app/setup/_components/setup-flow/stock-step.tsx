"use client";

import * as React from "react";
import { Warehouse } from "lucide-react";
import { TickList } from "@/components/onboarding/flow";
import { RollingNumber } from "@/components/onboarding/motion";
import { unitsOf } from "@/lib/inventory/rules";

import { type Setup } from "./use-setup";

/** Setup's "stock" screen: what it asks. */
export function StockStep({ s }: { s: Setup }) {
  const { view, items, setItems } = s;
  return (
    <>
      {/* The store fills as things are ticked: the count rolls, the shelf icon nods. */}
      <p
        aria-hidden
        className="mb-4 flex items-center gap-3 rounded-2xl bg-brand-subtle/60 px-4 py-3 text-[15px] text-fg"
      >
        <span key={items.length} className="ob-pop grid size-9 place-items-center rounded-xl bg-surface text-brand-fg">
          <Warehouse className="size-5" strokeWidth={1.7} />
        </span>
        <span>
          <RollingNumber value={items.length} className="font-bold" /> {items.length === 1 ? "item" : "items"} going
          into your store
        </span>
      </p>
      <TickList
        label="Stock items"
        items={view.items.map((i) => ({
          key: i.name,
          title: i.name,
          detail: `Counted in ${unitsOf(i.unit as Parameters<typeof unitsOf>[0])}`,
          locked: i.added ? "Added" : undefined,
        }))}
        ticked={items}
        onChange={setItems}
      />
    </>
  );
}
