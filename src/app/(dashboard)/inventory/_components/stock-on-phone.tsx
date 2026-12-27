"use client";

import type * as React from "react";

import { InventoryBoard } from "./inventory-board";
import { Snapshotted } from "@/components/offline/snapshot-part";

/*
 * The stock table as this phone last saw it (docs/offline.md, "Stock, the store count and the
 * hatchery"): with a signal it draws the server's items and keeps them; with none, what was kept,
 * "As of 09:14", with what's waiting on this phone counted in ("about").
 */
type Board = React.ComponentProps<typeof InventoryBoard>;

export function StockOnPhone({ farm, at, items, ...board }: Board & { farm: string | null; at: string }) {
  return (
    <Snapshotted snapshot={{ farm, part: "inventory.stock" }} live={items} at={at}>
      {(kept) => <InventoryBoard items={kept} {...board} />}
    </Snapshotted>
  );
}
