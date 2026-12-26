"use client";

import { DELIVERY_LABELS, PER_UNIT } from "@/lib/contracts/rules";
import type { ChangeTerms, ContractView } from "@/lib/contracts/service";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";

export const day = (d: string) => formatRange({ from: d, to: d });
export const short = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${d}T12:00:00Z`),
  );
export const month = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(`${d}T12:00:00Z`),
  );
export const birds = (n: number) => `${n.toLocaleString("en-NG")} bird${n === 1 ? "" : "s"}`;
/** Whole naira when there are no kobo. */
export const naira = (kobo: number) => (kobo % 100 ? formatNaira(kobo) : formatNaira(kobo).replace(/\.00$/, ""));

/** A term as a person would say it: "₦7,000 a bird", "200 birds a week", "14 days". */
export function termText(key: keyof ChangeTerms, t: ChangeTerms, c: ContractView): string {
  const v = t[key];
  if (v === null || v === undefined || v === "") return "none";
  switch (key) {
    case "priceKobo":
      return `${naira(v as number)} ${PER_UNIT[t.pricing ?? c.pricing]}`;
    case "pricing":
      return v === "perKg" ? "per kg" : "per bird";
    case "minBirds":
      return `${birds(v as number)} a ${t.minPer ?? c.minPer}`;
    case "minPer":
      return `a ${String(v)}`;
    case "deliveryEvery":
      return DELIVERY_LABELS[v as ContractView["deliveryEvery"]].toLowerCase();
    case "termsDays":
      return `${String(v)} days to pay`;
    case "startDate":
    case "endDate":
    case "reviewOn":
      return day(v as string);
    case "document":
      return (v as { name?: string }).name || "a signed copy";
    default:
      return String(v);
  }
}
export const TERM_NAMES: Record<keyof ChangeTerms, string> = {
  pricing: "Priced",
  priceKobo: "Price",
  minBirds: "Minimum",
  minPer: "Minimum per",
  deliveryEvery: "Deliveries",
  termsDays: "Payment",
  startDate: "Starts",
  endDate: "Ends",
  reviewOn: "Price review",
  notes: "Notes",
  document: "Signed copy",
};
