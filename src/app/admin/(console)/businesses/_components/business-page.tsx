"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { type BillingData, BillingSection } from "./billing-section";
import { DeletionSection } from "./deletion-section";
import { useCrumb } from "../../../_components/crumb";
import { SubscriptionAdmin } from "./subscription-admin";
import { type FeaturesData, FeaturesSection } from "./features-section";
import { FormAlert } from "@/components/auth";
import { PageHeader } from "@/components/kit/page-header";
import { type AuthError, authRequest } from "@/lib/auth/client";

type BusinessData = FeaturesData & { business: { id: string; name: string; slug: string; status: string } };

/**
 * One business: its name, then a section for each part of it staff look after: its billing, and
 * its features and limits. The rest of the business view arrives in phase 7, as more sections here.
 */
export function BusinessPage({
  businessId,
  canOverride,
  canDeal = false,
  canChange = false,
  canDelete = false,
  canSuspend = false,
  canRefund = false,
  canCheck = false,
}: {
  businessId: string;
  canOverride: boolean;
  canDeal?: boolean;
  canChange?: boolean;
  /** data.delete: stop or confirm a data deletion; business.suspend: pause or resume one. */
  canDelete?: boolean;
  canSuspend?: boolean;
  /** refund.issue: give back part or all of a payment, through Paystack. */
  canRefund?: boolean;
  /** payments.check: ask Paystack about payments still waiting. */
  canCheck?: boolean;
}) {
  const [data, setData] = React.useState<BusinessData | null>(null);
  const [billing, setBilling] = React.useState<BillingData | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const base = `/api/businesses/${businessId}`;
  useCrumb(data?.business.name);
  const path = `${base}/features`;

  React.useEffect(() => {
    let live = true;
    authRequest<BillingData>(`${base}/billing`, "GET")
      .then((result) => live && setBilling(result))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [base]);

  React.useEffect(() => {
    let live = true;
    authRequest<BusinessData>(path, "GET")
      .then((result) => live && setData(result))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [path]);

  return (
    <>
      <Link
        href="/businesses"
        className="focus-ring mb-3 inline-flex items-center gap-1.5 rounded text-sm font-semibold text-brand-fg hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden /> Businesses
      </Link>
      <PageHeader title={data?.business.name ?? "Business"} description={data ? data.business.slug : undefined} />
      {failure && <FormAlert title={failure.message} />}
      {data ? (
        <div className="space-y-6">
          {billing && (
            <BillingSection
              path={base}
              canDeal={canDeal}
              canChange={canChange}
              data={billing}
              onChange={async () => setBilling(await authRequest<BillingData>(`${base}/billing`, "GET"))}
            />
          )}
          {billing && (
            <SubscriptionAdmin
              path={base}
              subscription={billing.subscription}
              plans={billing.plans ?? []}
              payments={billing.payments ?? []}
              canChange={canChange}
              canRefund={canRefund}
              canCheck={canCheck}
              onChange={async () => setBilling(await authRequest<BillingData>(`${base}/billing`, "GET"))}
            />
          )}
          {billing?.deletion && (
            <DeletionSection
              path={base}
              businessName={data.business.name}
              deletion={billing.deletion}
              canDelete={canDelete}
              canSuspend={canSuspend}
              onChange={async () => setBilling(await authRequest<BillingData>(`${base}/billing`, "GET"))}
            />
          )}
          <FeaturesSection
            path={path}
            canChange={canOverride}
            data={data}
            onChange={async () => setData(await authRequest<BusinessData>(path, "GET"))}
          />
        </div>
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading the business…</p>
      )}
    </>
  );
}
