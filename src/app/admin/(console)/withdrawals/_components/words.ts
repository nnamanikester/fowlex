import type { BadgeTone } from "@/components/ui/badge";
import { formatMoney } from "@/lib/money";

/** A withdrawal's status in the console's words. */
export const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  review: { label: "Awaiting review", tone: "warning" },
  approval: { label: "Awaiting second owner", tone: "info" },
  pending: { label: "Processing", tone: "info" },
  otp: { label: "Processing", tone: "info" },
  success: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  reversed: { label: "Reversed", tone: "danger" },
  rejected: { label: "Rejected", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const RISK: Record<"high" | "medium" | "low", { label: string; tone: BadgeTone; hint: string }> = {
  high: { label: "High risk", tone: "danger", hint: "Look carefully: call the owner before it goes." },
  medium: { label: "Check", tone: "warning", hint: "Worth a glance at the business before it goes." },
  low: { label: "Low risk", tone: "success", hint: "Nothing unusual: can be approved with others." },
};

export const money = (kobo: number, currency = "NGN") => formatMoney(kobo, currency).replace(/\.00$/, "");

/** "5 hours ago", "2 days ago": how long something has waited. */
export function ago(iso: string, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
