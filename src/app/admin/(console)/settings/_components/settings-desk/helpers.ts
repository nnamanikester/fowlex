"use client";

import { Building2, CreditCard, LifeBuoy, Lock, Mail, Percent, ToggleRight } from "lucide-react";

import { SWITCHES, type SwitchEntry } from "@/lib/plans/switches";

export type Change = {
  id: string;
  at: string;
  byName: string;
  kind: string;
  reason: string;
  fields: string[];
  turned?: Record<string, boolean>;
};
export type FeatureRow = SwitchEntry & { on: boolean; plans: string[]; businesses: number; everyone: boolean };
type LastChanged = Record<string, { byName: string; at: string }>;
export type Overview = {
  can: { billing: boolean; support: boolean };
  company: { values: Record<string, unknown>; lastChanged: LastChanged; history: Change[] };
  billing: { values: Record<string, unknown>; lastChanged: LastChanged; history: Change[] };
  fees: { history: Change[] };
  support: {
    contacts: { whatsapp: string; email: string };
    macros: number;
    lastChanged: LastChanged;
    history: Change[];
  };
  email: { from: string; replyTo: string; sending: boolean };
  security: { idleMinutes: number; rememberDays: number };
  features: {
    rows: FeatureRow[];
    values: Record<string, boolean>;
    lastChanged: LastChanged;
    history: Change[];
  };
};

export const SECTIONS = [
  { id: "company", label: "Company and tax", icon: Building2, needs: "billing" },
  { id: "billing", label: "Billing", icon: CreditCard, needs: "billing" },
  { id: "fees", label: "Fees", icon: Percent, needs: "billing" },
  { id: "support", label: "Support", icon: LifeBuoy, needs: "support" },
  { id: "email", label: "Email", icon: Mail, needs: null },
  { id: "security", label: "Security", icon: Lock, needs: null },
  { id: "features", label: "Features", icon: ToggleRight, needs: "billing" },
] as const;

export const FIELD_WORDS: Record<string, string> = {
  companyName: "company name",
  address: "address",
  taxNumber: "tax number",
  vatOn: "VAT on or off",
  vatRate: "VAT rate",
  graceDays: "grace days",
  retryDays: "retries",
  retentionDays: "days data is kept",
  whatsapp: "WhatsApp",
  email: "support email",
  urgent: "urgent target",
  high: "high target",
  normal: "normal target",
  low: "low target",
  ...Object.fromEntries(SWITCHES.map((s) => [s.key, s.label])),
};

export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
/** "Changed by Sade, 3 Dec 2026": under each value. */
export const changedBy = (l: LastChanged, f: string) =>
  l[f] ? `Changed by ${l[f].byName}, ${day(l[f].at)}` : "Not changed yet";
