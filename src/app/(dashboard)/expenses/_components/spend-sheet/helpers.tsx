"use client";

import { type Category, type Unit } from "@/lib/inventory/rules";

export type SpendDefaults = {
  kind?: "stock" | "other";
  /** What an "other" expense is for: "equipment" opens on buying equipment. */
  category?: string;
  supplierId?: string;
  itemId?: string;
  batchId?: string;
  /** How many of the item, to start with (what was used and never bought). */
  quantity?: number;
  /** The day it was bought, to start with (when it first ran short, so that usage is costed). */
  date?: string;
};
export type NewItem = { name: string; category: Category; unit: Unit; unitKg: number | null };
export type Row = {
  key: number;
  itemId: string;
  newItem: NewItem | null;
  quantity: string;
  unitCostKobo: number | null;
};
export const NEW = "__new";
/** Charged to the hatchery rather than a batch: shared by the eggs in the incubators. */
export const HATCHERY = "hatchery";
export const freshItem = (): NewItem => ({ name: "", category: "feed", unit: "bag", unitKg: 25 });
export type Paid = "paystack" | "already" | "later";

export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
