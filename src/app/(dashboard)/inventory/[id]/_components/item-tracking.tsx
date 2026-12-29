"use client";

import Link from "next/link";

import { Panel } from "@/components/kit";
import type { ItemView } from "@/lib/inventory/items";
import { CATEGORY_LABELS, trackingOf } from "@/lib/inventory/rules";

/**
 * How an item's use is recorded (Phase 14). Feed, litter, fuel and the other everyday things are
 * counted: the farm's day says when a bag finishes, the store count says what's left, and Fowlex
 * shares what was used across the batches (nothing is logged every day since Phase 20). Drugs and
 * vaccines are always given to one batch, through its health record. Eggs, chicks and equipment
 * show nothing: they stay as they are.
 */
export function ItemTracking({ item }: { item: ItemView; canWrite?: boolean }) {
  const tracking = trackingOf(item);
  if (tracking === "kept") return null;

  if (tracking === "batch")
    return (
      <Panel title="How it's used" label="How it's used">
        <p className="text-sm text-fg-muted">
          {CATEGORY_LABELS[item.category]} are given to one batch at a time, so the dose and the days before the birds
          can be sold are kept. Record each one on the batch&apos;s <b className="text-fg">Health</b> tab, or in the
          daily log when it asks about medicine. Open it from{" "}
          <Link href="/batches" className="focus-ring rounded font-semibold text-brand-fg underline">
            Batches
          </Link>
          .
        </p>
      </Panel>
    );

  return (
    <Panel title="How it's used" label="How it's used">
      <p className="text-sm text-fg-muted">
        Counted: nobody measures it as they use it. Say when a bag finishes on the farm&apos;s day, or what&apos;s left
        when you count the store, and the use is shared across the batches that had birds.
      </p>
    </Panel>
  );
}
