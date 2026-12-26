"use client";

import { formatNaira as formatKobo } from "@/lib/money";
import { type OnlineOrderInput } from "@/lib/shop/rules";

/** Naira as buyers write it: "₦3,200", with kobo only when there are any. */
export const formatNaira = (kobo: number) => (kobo % 100 ? formatKobo(kobo) : formatKobo(kobo).replace(/\.00$/, ""));
export const QUICK = [10, 25, 50, 100, 200, 500];
export const KEEP = "fowlex.order.details";
export const kg = (grams: number) => `${(Math.round(grams / 100) / 10).toLocaleString("en-NG")} kg`;
export const birdsText = (n: number) => `${n.toLocaleString("en-NG")} bird${n === 1 ? "" : "s"}`;
export const newId = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, "");

export type Details = Pick<OnlineOrderInput, "name" | "phone" | "email" | "business" | "address">;
export const EMPTY: Details = { name: "", phone: "", email: "", business: "", address: "" };

/** Details from this phone's last order, so a returning customer types nothing. */
export function remembered(): Details | null {
  try {
    const raw = window.localStorage.getItem(KEEP);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Details>) } : null;
  } catch {
    return null;
  }
}

/** "Not you?": this phone forgets the last order's details. */
export function forgetDetails() {
  try {
    window.localStorage.removeItem(KEEP);
  } catch {
    // Nothing kept.
  }
}
