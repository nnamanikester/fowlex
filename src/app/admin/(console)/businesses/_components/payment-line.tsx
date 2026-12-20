"use client";

import * as React from "react";

import { CopyButton } from "@/components/kit/copy-button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatNaira } from "@/lib/money";

/** A payment to Fowlex, as the console's lists show it. */
export type PaymentLineData = {
  id: string;
  reference: string;
  status: string;
  channel?: string | null;
  amountKobo: number;
  refundedKobo: number;
  paidAt: string | null;
  createdAt: string | null;
};

const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));

/** Its state in words: paid, part-refunded, refunded, failed or waiting. */
export function paymentState(p: Pick<PaymentLineData, "status" | "amountKobo" | "refundedKobo">): {
  label: string;
  tone: BadgeTone;
} {
  if (p.refundedKobo > 0 && p.refundedKobo >= p.amountKobo) return { label: "Refunded", tone: "neutral" };
  if (p.refundedKobo > 0) return { label: `Part-refunded (${money(p.refundedKobo)})`, tone: "warning" };
  if (p.status === "success") return { label: "Paid", tone: "success" };
  if (p.status === "failed") return { label: "Failed", tone: "danger" };
  if (p.status === "pending") return { label: "Waiting", tone: "info" };
  return { label: p.status, tone: "neutral" };
}

const METHODS: Record<string, string> = {
  card: "Card",
  bank: "Bank",
  bank_transfer: "Bank transfer",
  dedicated_nuban: "Bank transfer",
  ussd: "USSD",
  mobile_money: "Mobile money",
  deal: "Deal (nothing to pay)",
};
/** How it was paid: card, bank transfer, a deal that left nothing to pay. */
export const paymentMethod = (channel: string | null | undefined) =>
  channel ? (METHODS[channel] ?? channel.replace(/_/g, " ")) : null;

/**
 * One payment in a list: when, how much, its state and how it was paid, its reference small and
 * copyable, and an action (Refund) at the end when given.
 */
export function PaymentLine({ payment: p, action }: { payment: PaymentLineData; action?: React.ReactNode }) {
  const state = paymentState(p);
  const method = paymentMethod(p.channel);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block text-fg">
          {when(p.paidAt ?? p.createdAt!)}
          {method && <span className="text-fg-muted"> · {method}</span>}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-fg-subtle">
          <span className="truncate font-mono">{p.reference}</span>
          <CopyButton value={p.reference} label={`Copy the reference ${p.reference}`} />
        </span>
      </span>
      <span className="num font-semibold text-fg">{money(p.amountKobo)}</span>
      <Badge tone={state.tone}>{state.label}</Badge>
      {action}
    </li>
  );
}
