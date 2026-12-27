"use client";

import { type FeatureKey } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";

export type Vat = { vatOn: boolean; vatRate: number };
export type Move = "now" | "renewal" | "never";
export type Preview = {
  newVersion: boolean;
  changesTerms: boolean;
  monthlyChangeKobo: number;
  businesses: {
    id: string;
    name: string;
    version: number;
    status: string;
    interval: string | null;
    farms: number | null;
    hasDeal: boolean;
    nowKobo: number | null;
    afterKobo: number | null;
  }[];
};

const countText = (n: number | null) => (n == null ? "" : String(n));
const count = (text: string) => (text.trim() === "" ? null : Number(text));
export const SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "pricing", label: "Pricing" },
  { id: "limits", label: "Farms and limits" },
  { id: "features", label: "Features" },
  { id: "trial", label: "Trial" },
  { id: "visibility", label: "Visibility" },
];

/** The form's values, as text where people type numbers. */
export function formOf(p: PlanView | null) {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    monthly: (p?.monthlyKobo ?? null) as number | null,
    yearly: (p?.yearlyKobo ?? null) as number | null,
    farms: countText(p ? p.farmsIncluded : 1),
    extraFarm: (p?.extraFarmKobo ?? null) as number | null,
    team: countText(p?.limits.team ?? null),
    houses: countText(p?.limits.houses ?? null),
    batches: countText(p?.limits.active_batches ?? null),
    features: (p?.features ?? []) as FeatureKey[],
    trialOn: p?.trial.on ?? false,
    trialDays: String(p?.trial.days || 14),
    card: p?.trial.cardNeeded ?? false,
    public: p?.public ?? true,
    isDefault: p?.isDefault ?? false,
  };
}
export type Form = ReturnType<typeof formOf>;

export function bodyOf(f: Form, p: PlanView | null) {
  return {
    name: f.name,
    description: f.description,
    monthlyKobo: f.monthly ?? 0,
    yearlyKobo: f.yearly ?? 0,
    farmsIncluded: count(f.farms),
    extraFarmKobo: f.extraFarm,
    limits: { team: count(f.team), houses: count(f.houses), active_batches: count(f.batches) },
    features: f.features,
    trial: { on: f.trialOn, days: f.trialOn ? Number(f.trialDays) : 0, cardNeeded: f.trialOn && f.card },
    public: f.public,
    sortOrder: p?.sortOrder ?? 99,
    isDefault: f.isDefault,
  };
}
