"use client";

import { type BadgeTone } from "@/components/ui/badge";
import type { DeskRow } from "@/lib/billing/desk";
import { formatNaira } from "@/lib/money";

export type Desk = {
  rows: DeskRow[];
  total: number;
  page: number;
  size: number;
  counts: Record<string, number>;
  strip: { subscriptions: number; paying: number; mrrKobo: number; arpuKobo: number; trialing: number };
  plans: { key: string; name: string; versions: number[] }[];
};
/** Rows a page. */
export const PAGE_SIZE = 50;
export const FILTER_KEYS = [
  "view",
  "q",
  "plan",
  "version",
  "interval",
  "status",
  "from",
  "to",
  "min",
  "max",
  "deal",
  "card",
] as const;
export const VIEWS: { id: string; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "trialing", label: "Trialing" },
  { id: "trial_ending", label: "Trials ending in 7 days" },
  { id: "past_due", label: "Past due" },
  { id: "grace", label: "Grace" },
  { id: "read_only", label: "Read-only" },
  { id: "paused", label: "Paused" },
  { id: "cancelling", label: "Cancelling" },
  { id: "cancelled", label: "Cancelled" },
  { id: "deal_ending", label: "Deal ending soon" },
];
export const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  trialing: { label: "Trialing", tone: "info" },
  past_due: { label: "Past due", tone: "warning" },
  grace: { label: "Grace", tone: "warning" },
  read_only: { label: "Read-only", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
export const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
export const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
      })
    : "–";
export const TABS = [
  { id: "list", label: "Subscriptions" },
  { id: "forecast", label: "Renewals, next 30 days" },
];
