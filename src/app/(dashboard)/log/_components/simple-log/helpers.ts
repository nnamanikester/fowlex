"use client";

import { type SupplyStock } from "../log-form";
import { formatRange } from "@/lib/dates";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { bagWords, type LogInput } from "@/lib/logs/rules";

/** A log already on the farm: which days of which batch it covers. */
export type Logged = { batchId: string; date: string; endDate: string | null };
export type Period = { key: "today" | "week" | "month" | "missed"; label: string; from: string; to: string | null };
export type Step =
  | "batch"
  | "period"
  | "normal"
  | "counts"
  | "eggs"
  | "feed"
  | "vaccines"
  | "medicine"
  | "used"
  | "weight"
  | "notes"
  | "check";

export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
export const day = (d: string) => formatRange({ from: d, to: d });
export const n = (v: number) => v.toLocaleString("en-NG");

/** Which step asks for a field, so a refused save goes back to it. */
export const STEP_OF: Partial<Record<keyof LogInput, Step>> = {
  batchId: "batch",
  date: "period",
  endDate: "period",
  deaths: "counts",
  sick: "counts",
  culls: "counts",
  eggs: "eggs",
  feedBags: "feed",
  bagLeftBefore: "feed",
  bagLeft: "feed",
  feedItemId: "feed",
  supplies: "used",
  avgWeightGrams: "weight",
  notes: "notes",
};

/** What was taken from each thing: full units, plus part of a bag for things in bags. */
export const taken = (items: SupplyStock[], qty: Record<string, number>, part: Record<string, number>) =>
  items
    .map((i) => ({ item: i, quantity: (qty[i.id] ?? 0) + (i.unit === "bag" ? (part[i.id] ?? 0) : 0) }))
    .filter((t) => t.quantity > 0);
/** "2 sachets Amprolium", "1 3/16 bags Wood shavings". */
export const amountOf = (item: SupplyStock, q: number) =>
  `${item.unit === "bag" ? bagWords(q, "") : quantity(q, item.unit as Unit)} ${item.name}`;
