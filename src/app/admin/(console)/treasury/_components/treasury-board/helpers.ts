"use client";

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const STATUS: Record<string, string> = {
  paid: "Paid: settled",
  expired: "Never paid: let go",
  waiting: "Still waiting",
  success: "Sent: settled",
  failed: "Failed: released",
  reversed: "Returned: reversed",
  pending: "Still on its way",
  otp: "Waiting for its OTP",
  error: "Paystack didn't answer: try again",
  missing: "Gone",
};

export type Open =
  "withdraw" | "bank" | "pin" | "funding" | "fund" | "opening" | "test" | "waiting" | "reconcile" | null;
