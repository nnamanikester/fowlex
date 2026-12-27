"use client";

import * as React from "react";
import { useFormik } from "formik";

import { type BatchInput } from "@/lib/batches/rules";
import type { HouseView } from "@/lib/houses/service";

export const n = (x: number) => x.toLocaleString("en-NG");
export const ORDER = [
  "type",
  "houseId",
  "placedOn",
  "breed",
  "delivered",
  "deadOnArrival",
  "freeExtras",
  "pricePerChickKobo",
  "supplierName",
  "targetSellAgeDays",
  "targetWeightGrams",
  "pointOfLayAgeDays",
  "layWeeks",
  "breeder",
  "cocks",
  "pricePerCockKobo",
  "ageAtPlacementDays",
  "notes",
] as const;

export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The hatchery isn't a saved supplier: its name is typed in. */
export const OTHER = "__other";

export type PaidBy = "transfer" | "cash" | "pos" | "later";
type BatchForm = ReturnType<typeof useFormik<BatchInput>>;
export type FieldsProps = {
  v: BatchInput;
  form: BatchForm;
  error: (name: keyof BatchInput) => string | undefined;
  numberField: (name: keyof BatchInput) => React.InputHTMLAttributes<HTMLInputElement>;
};
export type WeeksField = (
  name: "pointOfLayAgeDays" | "layWeeks",
  perWeek: number,
) => {
  name: string;
  className: string;
  decimals: number;
  value: number | null;
  onBlur: BatchForm["handleBlur"];
  onValueChange: (n: number | null) => void;
};

/** The house a new batch goes into first: an empty working one, else the first. */
export function firstHouse(houses: HouseView[]) {
  return houses.find((h) => h.status === "active" && h.batchCount === 0)?.id ?? houses[0]?.id ?? "";
}
