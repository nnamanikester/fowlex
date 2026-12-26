"use client";

import { type FeaturesData } from "../features-section";
import { type TimelineEvent } from "@/components/kit/timeline";
import type { TimelineEntry } from "@/lib/admin/business-profile";

export type BusinessData = FeaturesData & { business: { id: string; name: string; slug: string; status: string } };

export const BUSINESS_TABS = [
  { id: "overview", label: "Overview" },
  { id: "billing", label: "Billing" },
  { id: "people", label: "Farms and people" },
  { id: "usage", label: "Usage and features" },
  { id: "wallet", label: "Wallet" },
  { id: "support", label: "Support and notes" },
  { id: "timeline", label: "Timeline" },
];

export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

export const toEvents = (events: TimelineEntry[]): TimelineEvent[] =>
  events.map((e) => ({
    id: e.id,
    at: e.at,
    title: e.title,
    detail: e.detail || undefined,
    actor: e.actor || undefined,
    tone: e.tone,
  }));
