"use client";

import * as React from "react";

import { type CsvValue } from "@/lib/csv";

export type Column<T> = {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** What the column sorts by. Omit to make it unsortable. Money sorts by kobo. */
  sortValue?: (row: T) => string | number | null;
  /** The column in search and CSV. Money exports as naira numbers, not formatted text. */
  csv?: (row: T) => CsvValue;
  /** Numbers and money align right, with tabular figures. */
  align?: "left" | "right";
  /** Hidden below this breakpoint in the table, so the essentials fit; phone cards show it. */
  hideBelow?: "sm" | "md" | "lg" | "xl";
  /** Its total over every row the search keeps, in the totals row (and `totalCsv` in the CSV). */
  total?: (rows: T[]) => React.ReactNode;
  totalCsv?: (rows: T[]) => CsvValue;
  /** Off until someone turns it on under Columns. */
  defaultHidden?: boolean;
  /** False leaves it off the phone cards: for details the table has room for and a card doesn't. */
  onPhone?: boolean;
  className?: string;
};

export const HIDE = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
} as const;

/** Ticking rows to act on together (see DataTable's `selectable`). */
export type Selectable<T> = { actions: (rows: T[], clear: () => void) => React.ReactNode; label?: (row: T) => string };

/** What makes a row open on a click or Enter (or just focusable for the keys). */
export type RowProps = {
  onClick?: () => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  tabIndex?: number;
  "aria-label"?: string;
};
