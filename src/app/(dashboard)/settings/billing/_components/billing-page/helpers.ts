"use client";

import { type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";

export const day = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
export const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
export const TONES: Record<SubscriptionStatus, "success" | "info" | "warning" | "danger" | "neutral"> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  read_only: "danger",
  cancelled: "neutral",
};
export const PAID_NOTES = {
  success: { tone: "success", text: "Paid, thank you. Your subscription is active." },
  pending: {
    tone: "info",
    text: "Waiting for Paystack to confirm the payment. A transfer can take a few minutes; this page shows it once it lands.",
  },
  failed: {
    tone: "warning",
    text: "The payment didn't go through, and nothing was taken. Try again when you're ready.",
  },
} as const;
