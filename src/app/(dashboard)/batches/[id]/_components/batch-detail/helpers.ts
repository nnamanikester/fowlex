"use client";

import { formatRange } from "@/lib/dates";

export const TABS = [
  ["overview", "Overview", null],
  ["logs", "Daily logs", null],
  ["health", "Health", null],
  ["costs", "Costs", null],
  ["sales", "Sales", null],
] as const;
export type Tab = (typeof TABS)[number][0];

export const n = (x: number) => x.toLocaleString("en-NG");
export const day = (d: string) => formatRange({ from: d, to: d });
