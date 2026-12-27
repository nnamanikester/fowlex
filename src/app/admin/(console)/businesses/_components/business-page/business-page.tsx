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
import { PartFailed } from "@/components/kit/part-error";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { BusinessProfile, TimelineEntry } from "@/lib/admin/business-profile";
import type { Paged } from "@/lib/paging";
import { asProblem } from "@/lib/auth/client";
import { useConsolePart } from "@/lib/queries/admin";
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
  const base = `/api/businesses/${businessId}`;
  const featuresPath = `${base}/features`;
  const timelinePath = timelinePage > 1 ? `${base}/timeline?page=${timelinePage}` : `${base}/timeline`;
  // Each section by its own request (17.12): it shows as it lands, and fails on its own.
  const features = useConsolePart<BusinessData>("business-features", featuresPath);
  const billingQ = useConsolePart<BillingData>("business-billing", `${base}/billing`);
  const profileQ = useConsolePart<BusinessProfile>("business-profile", `${base}/profile`);
  const visitsQ = useConsolePart<{ visits: Visit[] }>("business-visits", `${base}/visit`);
  const timelineQ = useConsolePart<Paged<TimelineEntry>>("business-timeline", timelinePath);
  const data = features.data;
  const billing = billingQ.data ?? null;
  const profile = profileQ.data ?? null;
  const timeline = timelineQ.data ?? null;
  const events = timeline?.rows ?? null;
  const visits = visitsQ.data?.visits ?? [];
  useCrumb(data?.business.name);

  const reloadBilling = async () => void (await billingQ.refetch());
  const reloadProfile = async () => void (await profileQ.refetch());
  const reloadVisits = async () => void (await visitsQ.refetch());
  /** After a change: what it changed, and the timeline that now shows it. */
  const after = (fn: () => Promise<void>) => async () => {
    await Promise.all([fn(), timelineQ.refetch()]);
  };
  /** A section whose own request failed: its note, in its place, the rest carrying on. */
  const failed = (q: { error: unknown; refetch: () => unknown }, label: string) => (
    <PartFailed error={q.error} retry={() => void q.refetch()} label={label} />
  );

  if (features.error) return <FormAlert title={asProblem(features.error).message} />;
  if (!data) return <DetailSkeleton />;

  const sub = billing?.subscription;
  const owner = profile?.people.find((p) => p.role === "owner");
  // While the profile is on its way, its facts are the kit's skeleton, never "Not set": that's said
  // only once it has loaded and really is empty.
  const loadingProfile = !profile && !profileQ.error;
  const fromProfile = (value: React.ReactNode) =>
    profile ? (
      value
    ) : loadingProfile ? (
      <Skeleton className="h-4 w-28" />
    ) : (
      <span className="text-fg-subtle">Didn&apos;t load</span>
    );
  const facts = (
    <>
      <Facts
        title="Facts"
        items={[
          { label: "Business ID", value: null, copy: data.business.id },
          { label: "Short name", value: <span className="font-mono text-sm">{data.business.slug}</span> },
          { label: "Owner", value: fromProfile(owner ? `${owner.name} (${owner.email})` : null) },
          {
            label: "Plan",
            value: fromProfile(profile?.plan ? `${profile.plan.name} (v${profile.plan.version})` : null),
          },
          {
            label: "Region",
            value: fromProfile(profile ? `${profile.business.countryCode} · ${profile.business.currency}` : null),
          },
          { label: "Joined", value: fromProfile(day(profile?.business.createdAt) || null) },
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
      meta={
        loadingProfile
          ? [data.business.slug, <Skeleton inline key="profile" className="inline-block h-3.5 w-40 align-middle" />]
          : [
              owner ? owner.email : data.business.slug,
              profile ? (profile.plan ? `${profile.plan.name}` : "No plan") : null,
              profile?.business.createdAt ? `Joined ${day(profile.business.createdAt)}` : null,
            ].filter(Boolean)
      }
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
          <OverviewTab
            profile={profile}
            billing={billing}
            events={events}
            businessId={businessId}
            loading={{ profile: loadingProfile, billing: !billing && !billingQ.error }}
          />
          {profile && (
            <StandingSection
              base={base}
              businessName={data.business.name}
              status={profile.business.status}
              suspension={profile.business.suspension}
              deletionOpen={!!billing?.deletion && ["scheduled", "due", "paused"].includes(billing.deletion.status)}
              onChange={() =>
                void after(async () => {
                  await Promise.all([reloadProfile(), reloadBilling(), features.refetch()]);
                })()
              }
            />
          )}
        </>
      )}
      {tab === "billing" &&
        (billingQ.error ? (
          failed(billingQ, "Billing")
        ) : billing ? (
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
      {tab !== "billing" && tab !== "timeline" && profileQ.error && failed(profileQ, "Its profile")}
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
            onChange={after(async () => void (await features.refetch()))}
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
          {timelineQ.error ? (
            failed(timelineQ, "The timeline")
          ) : timeline ? (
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
