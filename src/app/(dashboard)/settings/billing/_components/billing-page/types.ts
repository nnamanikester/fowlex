"use client";

import { type Price, type PriceDeal } from "@/lib/billing/price";
import type { Usage } from "@/lib/billing/recommend";
import { type Interval, type SubscriptionStatus } from "@/lib/billing/status";
import type { MoneyRegion, PaymentFeeSchedule } from "@/lib/money/countries";
import { type FeatureKey, type Limits } from "@/lib/plans/features";

export type PlanChoiceData = {
  id: string;
  key: string;
  name: string;
  description: string;
  monthlyKobo: number;
  yearlyKobo: number;
  farmsIncluded: number | null;
  extraFarmKobo: number | null;
  features: FeatureKey[];
  limits: Limits;
  current: boolean;
};

export type BillingPageData = {
  subscription: {
    status: SubscriptionStatus;
    interval: Interval;
    farmsPaidFor: number;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
    trialAwaitingCard?: boolean;
    nextChargeAt: string | null;
    /** A refused charge: the next retry, or the end of the grace days. */
    nextRetryAt?: string | null;
    graceEndsAt?: string | null;
    cancelAtPeriodEnd: boolean;
    card: { last4: string; brand: string; expMonth: string; expYear: string } | null;
  } | null;
  readOnly: boolean;
  plan: { key: string; name: string } | null;
  price: Price | null;
  deal: (PriceDeal & { endsAt: string | null }) | null;
  settings: { vatOn: boolean; vatRate: number };
  plans: PlanChoiceData[];
  payments: {
    id: string;
    status: string;
    interval: Interval;
    farms: number;
    amountKobo: number;
    paidAt: string | null;
    createdAt: string | null;
    channel: string | null;
    /** Given back by Fowlex. */
    refundedKobo?: number;
  }[];
  activeFarms: number;
  /** A change waiting for the renewal: the plan it moves to, monthly or yearly, the farms, and when. */
  pending?: { plan: string; interval: Interval; farms: number; at: string | null } | null;
  /** Fowlex's invoices and receipts, by the payment each is for. */
  invoices?: { id: string; number: string; paymentId: string; issuedAt: string; totalKobo: number }[];
  /** How much of each limit the business uses now. */
  usage?: Usage[];
  /** On that plan (a subscription, or chosen for it), not just shown the default. */
  onPlan?: boolean;
  /** What it may use now, and what Fowlex added for it on top of its plan. */
  features?: FeatureKey[];
  extras?: FeatureKey[];
  /**
   * Paystack's fee on a payment, when Fowlex's Paystack passes it on to the payer (the fee
   * schedule's `feePaidBy`): its checkout adds it to what's due. Null when it doesn't.
   */
  paystackFee?: { region: MoneyRegion; schedule: PaymentFeeSchedule } | null;
};

/** What a change would do (src/lib/billing/changes.ts previewChange), as the page shows it before it's confirmed. */
export type ChangePreviewData = {
  kind: "trial" | "now" | "yearly_now" | "at_renewal";
  plan: { key: string; name: string };
  interval: Interval;
  farms: number;
  charge: Price | null;
  price: Price;
  effectiveAt: string;
  daysLeft: number;
  daysInPeriod: number;
  lose: {
    features: { key: string; label: string }[];
    limits: { key: string; from: number | null; to: number | null }[];
  };
  allowedFarms: number | null;
  openFarms: { id: string; name: string }[];
  mustClose: number;
};
