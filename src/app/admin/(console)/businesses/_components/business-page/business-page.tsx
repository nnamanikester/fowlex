"use client";

import * as React from "react";
import { Building2 } from "lucide-react";
import { type BillingData, BillingSection } from "../billing-section";
import { DeletionSection } from "../deletion-section";
import { FeaturesSection } from "../features-section";
import { StandingSection } from "../standing-section";
import { SubscriptionAdmin } from "../subscription-admin";
import { LookAsButton, type Visit, VisitsPanel } from "../visit-section";
import { SUB_TONES } from "../business-list";
import { useCrumb } from "../../../../_components/crumb";
import { FormAlert } from "@/components/auth";
import { DetailLayout, Facts, readTab } from "@/components/kit/detail-layout";
import { Panel } from "@/components/kit/panel";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";
import { Badge } from "@/components/ui/badge";
import type { BusinessProfile, TimelineEntry } from "@/lib/admin/business-profile";
import type { Paged } from "@/lib/paging";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { STATUS_LABELS } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";

import { BUSINESS_TABS, type BusinessData, day, toEvents } from "./helpers";
import { InvoicesPanel } from "./invoices-panel";
import { OverviewTab } from "./overview-tab";
import { PeopleTab } from "./people-tab";
import { SupportTab } from "./support-tab";
import { UsagePanel } from "./usage-panel";
import { WalletTab } from "./wallet-tab";

/**
 * One business (plan step 7.3): a header that says where it stands, tabs for each part staff look
 * after (billing with every subscription action, farms and people, usage and features, wallet and
 * withdrawals, support and private notes, and a timeline of everything that happened), and a
 * facts rail. Each change happens in its own sheet with a reason, and shows on the timeline.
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
  const { params, go } = useAddress();
  const tab = readTab(BUSINESS_TABS, params.get("tab"));
  // The timeline a page at a time on its tab; the overview shows the latest.
  const timelinePage = tab === "timeline" ? pageIn(params, "timelinePage") : 1;
  const [data, setData] = React.useState<BusinessData | null>(null);
  const [billing, setBilling] = React.useState<BillingData | null>(null);
  const [profile, setProfile] = React.useState<BusinessProfile | null>(null);
  const [timeline, setTimeline] = React.useState<Paged<TimelineEntry> | null>(null);
  const events = timeline?.rows ?? null;
  const [visits, setVisits] = React.useState<Visit[]>([]);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const base = `/api/businesses/${businessId}`;
  const featuresPath = `${base}/features`;
  const timelinePath = timelinePage > 1 ? `${base}/timeline?page=${timelinePage}` : `${base}/timeline`;
  useCrumb(data?.business.name);

  const reloadBilling = React.useCallback(async () => {
    setBilling(await authRequest<BillingData>(`${base}/billing`, "GET"));
  }, [base]);
  const reloadProfile = React.useCallback(async () => {
    setProfile(await authRequest<BusinessProfile>(`${base}/profile`, "GET"));
  }, [base]);
  const reloadVisits = React.useCallback(async () => {
    setVisits((await authRequest<{ visits: Visit[] }>(`${base}/visit`, "GET")).visits);
  }, [base]);
  const reloadTimeline = React.useCallback(async () => {
    setTimeline(await authRequest<Paged<TimelineEntry>>(timelinePath, "GET"));
  }, [timelinePath]);
  /** After a change: what it changed, and the timeline that now shows it. */
  const after = (fn: () => Promise<void>) => async () => {
    await Promise.all([fn(), reloadTimeline().catch(() => undefined)]);
  };

  React.useEffect(() => {
    let live = true;
    authRequest<BusinessData>(featuresPath, "GET")
      .then((result) => live && setData(result))
      .catch((e) => live && setFailure(e as AuthError));
    authRequest<BillingData>(`${base}/billing`, "GET")
      .then((result) => live && setBilling(result))
      .catch(() => {});
    authRequest<BusinessProfile>(`${base}/profile`, "GET")
      .then((result) => live && setProfile(result))
      .catch(() => {});
    authRequest<{ visits: Visit[] }>(`${base}/visit`, "GET")
      .then((result) => live && setVisits(result.visits))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [base, featuresPath]);
  React.useEffect(() => {
    let live = true;
    authRequest<Paged<TimelineEntry>>(timelinePath, "GET")
      .then((result) => live && setTimeline(result))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [timelinePath]);

  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <DetailSkeleton />;

  const sub = billing?.subscription;
  const owner = profile?.people.find((p) => p.role === "owner");
  const facts = (
    <>
      <Facts
        title="Facts"
        items={[
          { label: "Business ID", value: null, copy: data.business.id },
          { label: "Short name", value: <span className="font-mono text-sm">{data.business.slug}</span> },
          { label: "Owner", value: owner ? `${owner.name} (${owner.email})` : null },
          { label: "Plan", value: profile?.plan ? `${profile.plan.name} (v${profile.plan.version})` : null },
          { label: "Region", value: profile ? `${profile.business.countryCode} · ${profile.business.currency}` : null },
          { label: "Joined", value: day(profile?.business.createdAt) || null },
        ]}
      />
      {profile && (
        <Facts
          title="Money"
          items={[
            { label: "Wallet", value: formatNaira(profile.wallet.balance) },
            {
              label: "Withdrawals",
              value: profile.withdrawals.frozen ? (
                <Badge tone="danger">Frozen</Badge>
              ) : (
                <span className="text-fg">Open</span>
              ),
            },
          ]}
        />
      )}
    </>
  );

  return (
    <DetailLayout
      title={data.business.name}
      avatar={
        <span className="grid size-12 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
          <Building2 className="size-6" />
        </span>
      }
      status={
        <>
          {data.business.status !== "active" && (
            <Badge tone="danger">{data.business.status === "suspended" ? "Suspended" : "Closed"}</Badge>
          )}
          {/* Suspended says it all: the subscription's own status waits on the Billing tab. */}
          {sub && data.business.status === "active" && (
            <Badge tone={SUB_TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
          )}
        </>
      }
      meta={[
        owner ? owner.email : data.business.slug,
        profile?.plan ? `${profile.plan.name}` : "No plan",
        profile?.business.createdAt ? `Joined ${day(profile.business.createdAt)}` : null,
      ].filter(Boolean)}
      actions={
        <LookAsButton
          base={base}
          businessName={data.business.name}
          ownerName={owner?.name ?? null}
          onStarted={() => void after(reloadVisits)()}
        />
      }
      tabs={BUSINESS_TABS}
      tab={tab}
      path={`/businesses/${businessId}`}
      facts={facts}
    >
      {tab === "overview" && (
        <>
          <OverviewTab profile={profile} billing={billing} events={events} businessId={businessId} />
          {profile && (
            <StandingSection
              base={base}
              businessName={data.business.name}
              status={profile.business.status}
              suspension={profile.business.suspension}
              deletionOpen={!!billing?.deletion && ["scheduled", "due", "paused"].includes(billing.deletion.status)}
              onChange={() =>
                void after(async () => {
                  await Promise.all([
                    reloadProfile(),
                    reloadBilling(),
                    authRequest<BusinessData>(featuresPath, "GET").then(setData),
                  ]);
                })()
              }
            />
          )}
        </>
      )}
      {tab === "billing" &&
        (billing ? (
          <>
            <BillingSection
              path={base}
              canDeal={canDeal}
              canChange={canChange}
              data={billing}
              onChange={after(reloadBilling)}
            />
            <SubscriptionAdmin
              path={base}
              subscription={billing.subscription}
              plans={billing.plans ?? []}
              payments={billing.payments ?? []}
              canChange={canChange}
              canRefund={canRefund}
              canCheck={canCheck}
              onChange={after(reloadBilling)}
            />
            {billing.deletion && (
              <DeletionSection
                path={base}
                businessName={data.business.name}
                deletion={billing.deletion}
                canDelete={canDelete}
                canSuspend={canSuspend}
                onChange={after(reloadBilling)}
              />
            )}
            <InvoicesPanel invoices={profile?.invoices ?? []} />
          </>
        ) : (
          <DetailSkeleton />
        ))}
      {tab === "people" && profile && (
        <PeopleTab profile={profile} businessId={businessId} onChange={() => void after(reloadProfile)()} />
      )}
      {tab === "usage" && (
        <>
          {profile && <UsagePanel usage={profile.usage} />}
          <FeaturesSection
            path={featuresPath}
            canChange={canOverride}
            data={data}
            onChange={after(async () => setData(await authRequest<BusinessData>(featuresPath, "GET")))}
          />
        </>
      )}
      {tab === "wallet" && profile && (
        <WalletTab profile={profile} business={data.business} onFunded={after(reloadProfile)} />
      )}
      {tab === "support" && profile && (
        <>
          <SupportTab profile={profile} base={base} onNote={after(reloadProfile)} />
          <VisitsPanel base={base} visits={visits} onChange={() => void after(reloadVisits)()} />
        </>
      )}
      {tab === "timeline" && (
        <Panel label="Timeline" title="Everything that happened" description="Newest first. Lagos time.">
          {timeline ? (
            <div className="space-y-4">
              <Timeline events={toEvents(timeline.rows)} empty="Nothing has happened here yet." />
              <ServerPager
                page={timeline.page}
                size={timeline.size}
                total={timeline.total}
                onPage={(p) => go({ timelinePage: p })}
              />
            </div>
          ) : (
            <DetailSkeleton />
          )}
        </Panel>
      )}
    </DetailLayout>
  );
}
