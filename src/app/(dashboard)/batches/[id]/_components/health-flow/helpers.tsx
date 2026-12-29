"use client";

import { Banknote, CreditCard, HandCoins, Landmark, Pill, Stethoscope, Syringe } from "lucide-react";

import { type Option } from "@/components/flow";
import { type PaidHow } from "@/lib/health/flow";
import { type HealthKind } from "@/lib/health/rules";

export type StockChoice = {
  id: string;
  name: string;
  unit: string;
  /** Its kind in the store (vaccine, medication…), so vaccines and drugs are offered apart. */
  category?: string;
  onHand: number;
  /** A drug's days before birds can go for meat, from its item. */
  withdrawalDays?: number | null;
  /** Less what this phone has taken and not yet sent: "about" until the server agrees. */
  about?: boolean;
};

/** The way the person last paid for something, kept on this phone (shared with Spend money). */
const METHOD_KEY = "fowlex.spend.method";
export const PAID: Option<PaidHow>[] = [
  { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
  { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
  { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
  { value: "later", title: "Still owed", detail: "Shows as owed until it's paid", icon: <HandCoins aria-hidden /> },
];
export const KINDS: Option<HealthKind>[] = [
  { value: "vaccination", title: "A vaccine", detail: "From the programme, or another", icon: <Syringe aria-hidden /> },
  { value: "medication", title: "Medicine", detail: "A drug, vitamins, a dewormer", icon: <Pill aria-hidden /> },
  {
    value: "vet-visit",
    title: "The vet came",
    detail: "What it cost and what they said",
    icon: <Stethoscope aria-hidden />,
  },
];
export const DRINKING_WATER = "Drinking water";

export const lastMethod = (): PaidHow | null => {
  try {
    const kept = window.localStorage.getItem(METHOD_KEY);
    return PAID.some((p) => p.value === kept) ? (kept as PaidHow) : null;
  } catch {
    return null;
  }
};
export const keepMethod = (method: PaidHow) => {
  try {
    window.localStorage.setItem(METHOD_KEY, method);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
