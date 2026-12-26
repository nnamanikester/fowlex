"use client";

import { type LogInput } from "@/lib/logs/rules";

export type Values = Omit<LogInput, "batchId" | "date" | "endDate">;
/** A feed item a log can take from: id, name, kg in a unit, and what's left. */
export type FeedStock = {
  id: string;
  name: string;
  unit: string;
  unitKg: number | null;
  onHand: number;
  /** Logged every day, not counted (Phase 14): only these are asked for in the log. */
  logDaily?: boolean;
};
/** Anything else a log can take from stock: drugs, vaccines, disinfectant, litter, fuel… */
export type SupplyStock = {
  id: string;
  name: string;
  unit: string;
  category: string;
  onHand: number;
  /** A counted kind logged every day instead (Phase 14): only these, and equipment, are asked for. */
  logDaily?: boolean;
  /** Drugs: days after a dose before birds can go for meat. */
  withdrawalDays?: number | null;
};
