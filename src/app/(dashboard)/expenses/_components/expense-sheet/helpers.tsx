"use client";

import { type BadgeTone } from "@/components/ui/badge";
import { formatRange } from "@/lib/dates";
import { type PaymentStatus } from "@/lib/expenses/rules";
import type { Charges } from "@/lib/money/charges";

export const PAYMENT_TONE: Record<PaymentStatus, BadgeTone> = {
  unpaid: "warning",
  paying: "info",
  otp: "warning",
  paid: "success",
  failed: "danger",
};
/** A page of an expense's transfers, newest first. */
const PAYOUTS_A_PAGE = 10;
export const payoutsAt = (id: string, page: number) =>
  `/api/expenses/${id}/payouts?page=${page}&size=${PAYOUTS_A_PAGE}`;

export const day = (d: string) => formatRange({ from: d, to: d });
export type Preview = {
  amountKobo: number;
  recipient: { accountName: string; bankName: string; accountNumber: string };
  balanceKobo: number;
  enough: boolean;
  feeKobo: number;
  /** The amount, each charge and the total that leaves the balance. */
  charges: Charges;
};
