"use client";

import { type BadgeTone } from "@/components/ui/badge";
import type { WithdrawalView } from "@/lib/wallets/withdrawals";

export const STATUS: Record<WithdrawalView["status"], { label: string; tone: BadgeTone }> = {
  approval: { label: "Waiting for an owner", tone: "warning" },
  review: { label: "Fowlex is checking", tone: "info" },
  pending: { label: "On its way", tone: "info" },
  otp: { label: "On its way", tone: "info" },
  success: { label: "Sent", tone: "success" },
  failed: { label: "Didn't go", tone: "danger" },
  reversed: { label: "Came back", tone: "danger" },
  rejected: { label: "Stopped", tone: "neutral" },
  expired: { label: "Not approved in time", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** A fresh idempotency key for one withdrawal request: the same key twice is the same withdrawal. */
export const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The address's key for the page of withdrawals shown. */
export const PAGE_PARAM = "withdrawals";

export type Open = null | "withdraw" | "bank" | "pin" | "settings" | { approve: WithdrawalView };
